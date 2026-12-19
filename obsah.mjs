import { instructions } from './zadani.mjs';

export const DEFAULT_MODEL = 'google/gemini-4-neon';
export const MAX_OUTPUT_TOKENS = 65_536;

const ASPECTS = ['typ studie', 'vzorek', 'srovnání a zkreslení', 'přesvědčivost výsledků',
  'předregistrace', 'data a kód', 'peníze a střet zájmů'];
// Když model tvrdí, že studie něco neuvádí, a text přitom obsahuje tyhle výrazy, tvrzení neukážeme.
const MENTIONS = {
  'předregistrace': /pre-?regist|clinicaltrials\.gov|\bNCT\d{8}|\bPROSPERO\b|předregist/iu,
  'data a kód': /data (?:and \w+ )?(?:availab|access)|github\.com|zenodo|figshare|dostupnost dat/iu,
  'peníze a střet zájmů': /\bfund(?:ed|ing)\b|\bgrants?\b|(?:competing|conflicts? of|declaration of) interest|střet\p{L}* zájmů/iu,
};

const string = { type: 'string' };
const list = items => ({ type: 'array', items });
const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const choice = (...values) => ({ type: 'string', enum: values });
const citation = object({
  part: { type: 'integer' }, locator: string, excerpt: string, translation: string,
});
const citations = list(citation);
const claim = object({ title: string, text: string, citations });
const note = object({ title: string, text: string });
const point = object({ label: string, value: string, citations });
const chart = object({ title: string, unit: string, note: string, points: list(point) });
const limit = object({ ...claim.properties, weight: choice('malá', 'střední', 'velká') });

export const studySchema = object({
  sourceStatus: choice('full_text', 'incomplete'),
  originalTitle: string,
  authors: list(string),
  institutions: list(string),
  publication: string,
  date: string,
  isPreprint: { type: 'boolean' },
  headline: string,
  lead: object({ text: string, citations }),
  keyNumbers: list(object({ value: string, label: string, citations })),
  bottomLine: string,
  appraisal: list(object({
    aspect: choice(...ASPECTS),
    verdict: choice('silná stránka', 'slabina', 'neutrální', 'netýká se', 'studie neuvádí'),
    text: string,
    citations,
  })),
  terms: list(note),
  background: list(claim),
  method: list(claim),
  methodDetail: list(claim),
  charts: list(chart),
  findings: list(claim),
  authorLimits: list(limit),
  outsideLimits: list(limit),
  editorial: string,
  impacts: list(note),
  questions: list(note),
});

async function originalPdfPart(pdf) {
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  // Délka mezikroku je dělitelná třemi, aby se bloky base64 daly spojit bez výplně uprostřed.
  const chunkSize = 24 * 1024;
  let base64 = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    base64 += btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return {
    type: 'file',
    file: { filename: pdf.name, file_data: `data:application/pdf;base64,${base64}` },
  };
}

function responseError(message, payload, choice) {
  // Do hlášky přebíráme jen krátké identifikátory a kódy, ne obsah chyby od poskytovatele.
  const details = [payload?.id, payload?.provider, choice?.native_finish_reason || choice?.finish_reason]
    .filter(value => typeof value === 'string' && /^[a-z0-9][a-z0-9_. -]{0,79}$/i.test(value));
  const id = details.length ? ` (${details.join(' · ')})` : '';
  const cost = Number.isFinite(payload?.usage?.cost) ? ` Cena dle OpenRouteru ${payload.usage.cost.toFixed(4)} USD.` : '';
  return new Error(message + id + cost);
}

function providerError(status) {
  switch (status) {
    case 400: return 'OpenRouter odmítl parametry požadavku (400).';
    case 401: return 'OpenRouter klíč nepřijal. Zkontroluj ho ve svém účtu.';
    case 402: return 'Na OpenRouteru došel kredit nebo limit tohoto klíče.';
    case 403: return 'OpenRouter nebo poskytovatel zamítl přístup k modelu (403).';
    case 404: return 'OpenRouter nenašel dostupného poskytovatele pro tento model a vstup (404).';
    case 408:
    case 504: return 'Poskytovatel modelu překročil časový limit.';
    case 429: return 'OpenRouter nebo poskytovatel právě omezuje počet požadavků. Zkus to později.';
    case 502:
    case 503: return `Poskytovatel modelu je dočasně nedostupný nebo vrátil chybu (${status}).`;
    default: return Number.isInteger(status) && status >= 400 && status < 600
      ? `OpenRouter API odpovědělo chybou (${status}).` : 'OpenRouter oznámil chybu při generování.';
  }
}

function connectionError(error) {
  if (error.name === 'TimeoutError') return new Error('Model neodpověděl do deseti minut. Zkus to znovu.');
  if (error instanceof TypeError) return new Error('Spojení s OpenRouterem selhalo. Zkontroluj připojení a zkus to znovu.');
  return error;
}

export async function requestStudy({ source, publication, model, apiKey, fetcher = fetch }) {
  const text = JSON.stringify({ registeredType: publication.type, parts: source.parts });
  const content = source.pdf ? [{ type: 'text', text }, await originalPdfPart(source.pdf)] : text;
  let response;
  try {
    response = await fetcher('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(600_000),
      body: JSON.stringify({
        model,
        reasoning: { effort: 'high', exclude: true },
        max_tokens: MAX_OUTPUT_TOKENS,
        provider: { require_parameters: true },
        ...(source.pdf ? { plugins: [{ id: 'file-parser', pdf: { engine: 'native' } }] } : {}),
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'study_summary', strict: true, schema: studySchema },
        },
      }),
    });
  } catch (error) {
    throw connectionError(error);
  }
  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw connectionError(error);
    if (response.ok) throw new Error('OpenRouter poslal nečitelnou odpověď.');
  }

  const choice = payload?.choices?.[0];
  const apiError = payload?.error || choice?.error;
  const finish = choice?.finish_reason;
  if (choice?.message?.refusal || finish === 'content_filter' || apiError?.metadata?.error_type === 'refusal') {
    throw responseError('Model zpracování tohoto textu odmítl.', payload, choice);
  }
  if (!response.ok || apiError || finish === 'error') {
    const status = Number(apiError?.code) || response.status;
    throw responseError(providerError(status), payload, choice);
  }
  if (finish === 'length' || choice?.native_finish_reason === 'MAX_TOKENS') {
    throw responseError('Model vyčerpal limit výstupu. Odpověď může být uříznutá a HTML z ní nelze sestavit.', payload, choice);
  }
  if (finish !== 'stop') {
    throw responseError('OpenRouter neposlal potvrzení, že model odpověď dokončil.', payload, choice);
  }
  const json = choice.message?.content;
  if (typeof json !== 'string' || !json.trim()) {
    throw responseError('Model odpověď ukončil bez shrnutí.', payload, choice);
  }
  let study;
  try {
    study = JSON.parse(json);
  } catch {
    throw responseError('Model poslal shrnutí v nečitelném formátu.', payload, choice);
  }
  return { study, usage: payload.usage };
}

// Sazba a model píšou uvozovky, pomlčky a slitky různě. Při hledání citace na tom nezáleží.
const plainTypography = text => text.replace(/[‘’‚‛`´]/gu, "'").replace(/[“”„‟«»]/gu, '"')
  .replace(/[‐‑‒–—−]/gu, '-').replace(/[\ufb00-\ufb06]/gu, ligature => ligature.normalize('NFKC'));
const compact = text => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const lineHyphen = /(\p{L})[-\u00ad\u2010\u2011][ \t]*\r?\n[ \t]*(?=\p{L})/gu;

function citationForms(text) {
  // Zlomené slovo může být po spojení řádků se spojovníkem i bez něj.
  const forms = [text, text.replace(lineHyphen, '$1-'), text.replace(lineHyphen, '$1')];
  return new Set(forms.map(form => compact(plainTypography(form.replace(/\u00ad/gu, '')))));
}

// Spojovník za číslicí, písmenem nebo procentem je rozsah či součást názvu (18-65, GPT-4), ne minus.
const numberPattern = new RegExp([
  /(?:(?<![\p{L}\d%])[+−-])?/,
  // Tisíce oddělené mezerou, tisíce oddělené anglickou čárkou, prosté číslo, nebo zápis .05 bez nuly.
  /(?:\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+(?!\d)|[1-9]\d{0,2}(?:,\d{3})+(?!\d)|\d+|(?<![\p{L}\d)])(?=\.\d))/,
  /(?:[,.]\d+)?(?:e[+−-]?\d+)?(?:\s*(?:%|procent\p{L}*|per\s?cent\p{L}*))?/,
].map(part => part.source).join(''), 'giu');

function numbers(text, isSource = false) {
  return [...text.matchAll(numberPattern)].map(match => {
    const [token] = match;
    const unit = /[%\p{L}]/u.test(token.replace(/e[+−-]?\d+/i, '')) ? '%' : '';
    const digits = token.match(/^[+−-]?[\d\s,.]+(?:e[+−-]?\d+)?/iu)[0].replace(/\s/gu, '').replace('−', '-');
    const decimal = Number(digits.replace(',', '.')) + unit;
    const grouped = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(digits) ? Number(digits.replaceAll(',', '')) + unit : '';
    // Zápis 1,234 je česky desetinné číslo, anglicky tisíce. U 28,000 nebo 1,234,567 pochyby nejsou.
    const ambiguous = /^[+-]?\d+,(?!000)\d{3}$/.test(digits);
    const values = !grouped ? [decimal] : !ambiguous ? [grouped] : isSource ? [decimal, grouped] : [decimal];
    // V rozsahu „21 až 89 %“ patří jednotka k oběma číslům.
    const sharesUnit = !unit && /^\s*(?:až|do|a|to|and|[-–—])\s*[+−-]?\d[\d.,]*\s*(?:%|procent|per\s?cent)/iu
      .test(text.slice(match.index + token.length));
    if (sharesUnit) values.push(...values.map(value => value + '%'));
    return { values, inName: /\p{L}[-‐‑–]?$/u.test(text.slice(0, match.index)) };
  });
}

const excluded = /^(?:abstract|abstrakt|souhrn|zhrnutie|summary|references|literatura|bibliography|citations)\s*[:.]?$/iu;
// U nadpisu na stejném řádku s textem („Results: …“) poznáme strukturovaný abstrakt.
const sectionHeading = /^[ \t]*(?:(?:\d+|[ivx]+)\.?[ \t]+)?(abstract|abstrakt|souhrn|zhrnutie|references|literatura|bibliography|introduction|úvod|(?:(?:materials?|patients|participants)[ \t]+and[ \t]+)?methods?|metod\p{L}*|results?(?:[ \t]+and[ \t]+discussion)?|výsledky|discussion|diskus[ei]|conclusions?|závěr)\b[ \t]*(?=[:.\n]|$)/gimu;

function articleBody(part) {
  if (excluded.test(part.label.trim())) return [];
  const headings = [...part.text.matchAll(sectionHeading)];
  const beginning = part.text.slice(0, headings[0]?.index ?? part.text.length);
  let inAbstract = false;
  const segments = headings.flatMap((heading, index) => {
    const isExcluded = excluded.test(heading[1]);
    const runsOn = /^[:.][ \t]*\S/.test(part.text.slice(heading.index + heading[0].length));
    inAbstract = isExcluded || (inAbstract && runsOn && !/^(?:introduction|úvod)$/i.test(heading[1]));
    return inAbstract ? [] : [part.text.slice(heading.index, headings[index + 1]?.index ?? part.text.length)];
  });
  return [beginning, ...segments];
}

export function verifyStudy(study, source) {
  if (study.sourceStatus !== 'full_text') {
    throw new Error('Zdroj neobsahuje celý text potřebný ke shrnutí. Zkus úplné PDF nebo plný text.');
  }

  const parts = new Map(source.parts.map(part => [part.id, {
    ...part, text: compact(part.text), whole: [...citationForms(part.text)],
    body: articleBody(part).flatMap(segment => [...citationForms(segment)]),
  }]));
  let omitted = 0;
  const mentioned = new Set(source.parts.flatMap(part => numbers(part.text, true)).flatMap(number => number.values));
  function backedBy(text, citations) {
    const cited = new Set(citations.flatMap(citation => numbers(citation.excerpt, true)).flatMap(number => number.values));
    // Číslo v názvu (CO2, GPT-4) není údaj. Stačí, že ho studie někde uvádí.
    return numbers(text).every(({ values, inName }) => values.some(value => (inName ? mentioned : cited).has(value)));
  }

  function verifiedCitations(items, result = false) {
    return items.flatMap(item => {
      const excerpt = compact(item.excerpt);
      if (excerpt.length < 12 || excerpt.length > 350) {
        omitted++;
        return [];
      }
      const forms = [...citationForms(item.excerpt)];
      const matches = part => (result ? part.body : part.whole).some(text =>
        forms.some(form => form.length >= 12 && text.includes(form)));
      let part = parts.get(item.part);
      if (!part || !matches(part)) {
        // Číslo části opravíme jen při jediné shodě ve zdroji.
        const candidates = [...parts.values()].filter(matches);
        if (candidates.length !== 1) {
          omitted++;
          return [];
        }
        [part] = candidates;
      }
      const locator = compact(item.locator);
      const label = part.label || (source.parts.length === 1 ? 'Plný text' : `Část ${part.id}`);
      return [{
        excerpt,
        translation: item.translation.trim(),
        location: locator && part.text.toLowerCase().includes(locator.toLowerCase()) && locator !== label
          ? `${label} · ${locator}` : label,
      }];
    });
  }

  function grounded(items, maximum, result = false) {
    return items.slice(0, maximum).flatMap(item => {
      const citations = verifiedCitations(item.citations, result);
      if (!item.text.trim() || !citations.length || !backedBy(`${item.title || ''} ${item.text}`, citations)) {
        omitted++;
        return [];
      }
      return [{ ...item, citations }];
    });
  }

  // Časopisy někdy sázejí titulky a jména jinou velikostí písmen než bibliografický záznam.
  const searchable = [...parts.values()].map(part => plainTypography(part.text).toLowerCase());
  const inSource = value => {
    const key = compact(plainTypography(value)).toLowerCase();
    return key && searchable.some(text => text.includes(key));
  };
  const originalTitle = inSource(study.originalTitle) ? compact(study.originalTitle) : '';
  const lead = grounded([study.lead], 1, true)[0] || null;
  const findings = grounded(study.findings, 5, true);
  const method = grounded(study.method, 4);
  const keyNumbers = grounded(study.keyNumbers.map(item => ({ ...item, title: item.value, text: item.label })), 4, true);
  const methodDetail = grounded(study.methodDetail, 4);

  const cleanNotes = (items, maximum) => items.slice(0, maximum).filter(item => {
    if (!item.title.trim() || !item.text.trim()) return false;
    const clean = backedBy(`${item.title} ${item.text}`, []);
    if (!clean) omitted++;
    return clean;
  });

  const charts = study.charts.slice(0, 3).flatMap(chart => {
    const points = chart.points.slice(0, 12).flatMap(point => {
      const citations = verifiedCitations(point.citations, true);
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(point.value) || !Number.isFinite(Number(point.value))
          || !citations.length || !backedBy(`${point.value}${/%|procent/i.test(chart.unit) ? ' %' : ''} ${point.label}`, citations)) {
        omitted++;
        return [];
      }
      return [{ label: point.label, value: Number(point.value), citations }];
    });
    if (points.length < 2) return [];
    if (!backedBy(`${chart.title} ${chart.unit} ${chart.note}`, points.flatMap(point => point.citations))) {
      omitted++;
      return [];
    }
    return [{ ...chart, points }];
  });
  const plain = text => {
    if (backedBy(text, [])) return text.trim();
    omitted++;
    return '';
  };

  const appraisal = ASPECTS.flatMap(aspect => {
    const item = study.appraisal.find(candidate => candidate.aspect === aspect);
    if (!item || item.verdict === 'netýká se') return [];
    if (item.verdict !== 'studie neuvádí') return grounded([item], 1);
    if (source.parts.some(part => MENTIONS[aspect]?.test(part.text))) {
      omitted++;
      return [];
    }
    return [{ aspect, verdict: item.verdict, text: 'Zmínku o tom jsme v textu studie nenašli.', citations: [] }];
  });

  if (!lead && !findings.length && !method.length && !methodDetail.length && !charts.length) {
    throw new Error('Model nevrátil ověřitelný doklad k hlavním částem studie. Shrnutí se nepodařilo sestavit.');
  }
  const missingSections = [
    !lead && 'úvod', !method.length && !methodDetail.length && 'metodika',
    !findings.length && 'hlavní zjištění',
  ].filter(Boolean);

  return {
    originalTitle,
    authors: study.authors.filter(inSource),
    institutions: study.institutions.filter(inSource),
    publication: inSource(study.publication) ? study.publication : '',
    date: inSource(study.date) ? study.date : '',
    isPreprint: study.isPreprint,
    headline: lead && study.headline.trim() && backedBy(study.headline, lead.citations)
      ? study.headline.trim() : originalTitle || 'Shrnutí studie',
    lead,
    terms: cleanNotes(study.terms, 4),
    background: grounded(study.background, 2),
    method,
    methodDetail,
    charts,
    findings,
    authorLimits: grounded(study.authorLimits, 6),
    outsideLimits: cleanNotes(study.outsideLimits, 4).map(item => ({ ...item, citations: verifiedCitations(item.citations) })),
    editorial: plain(study.editorial),
    bottomLine: plain(study.bottomLine),
    appraisal,
    keyNumbers,
    impacts: cleanNotes(study.impacts, 3),
    questions: cleanNotes(study.questions, 3),
    missingSections,
    omitted,
  };
}
