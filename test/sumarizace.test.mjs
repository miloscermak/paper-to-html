import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_MODEL, MAX_OUTPUT_TOKENS, requestStudy, verifyStudy } from '../obsah.mjs';
import { summarize } from '../sumarizuj.mjs';
import { checkPublication, headerDoi, pdfDoi, titleMatches } from '../publikace.mjs';
import { fromEuropePmc } from '../europepmc.mjs';
import { renderPage } from '../stranka.mjs';
import { loadSource } from '../zdroj.mjs';

const title = 'Reading With a View';
const abstract = 'The sample contained 999 readers on a previously reported occasion.';
const recruitment = 'The researchers invited 40 volunteers through the local library.';
const result = 'At home, 28 readers preferred the window seat.';
const secondResult = 'In the library, 18 readers preferred the window seat.';
const sourceText = `${title}\nAlex Reed\nDOI: 10.5555/demo
Abstract
${abstract}
Methods
${recruitment}
Results
${result} ${secondResult}
Discussion
${'The researchers discuss how lighting and furniture influence reading. '.repeat(16)}`;

function example() {
  const citation = excerpt => ({ part: 1, locator: '', excerpt, translation: '' });
  const claim = (title, text, excerpt) => ({ title, text, citations: [citation(excerpt)] });
  const point = (label, value, excerpt) => ({ label, value, citations: [citation(excerpt)] });
  return {
    sourceStatus: 'full_text', originalTitle: title, authors: ['Alex Reed'], institutions: [],
    publication: '', date: '', isPreprint: false,
    headline: 'Kde se lépe čte',
    lead: claim('', 'Doma dalo přednost oknu 28 čtenářů.', result),
    keyNumbers: [{ value: '28 čtenářů', label: 'Tolik lidí dalo doma přednost oknu.', citations: [citation(result)] }],
    bottomLine: 'Studie ukazuje oblibu okna, ne její příčinu.',
    appraisal: [{ aspect: 'vzorek', verdict: 'slabina', text: 'Lidé přišli z jedné knihovny.', citations: [citation(recruitment)] },
      { aspect: 'předregistrace', verdict: 'studie neuvádí', text: '', citations: [] }],
    terms: [{ title: 'Vzorek', text: 'Lidé, které výzkumníci zapojili.' }],
    background: [claim('Předtím', 'Pokus probíhal v knihovně.', recruitment)],
    method: [claim('Výběr lidí', 'Knihovna oslovila 40 lidí.', recruitment),
      claim('Odpovědi', 'Čtenáři popisovali, kde sedí.', result)],
    methodDetail: [],
    charts: [
      { title: 'Obliba místa u okna', unit: 'čtenářů', note: '', points: [
        point('Doma', '28', result), point('V knihovně', '18', secondResult),
      ] },
      { title: 'Druhé zobrazení', unit: 'čtenářů', note: '', points: [
        point('Doma', '28', result), point('V knihovně', '18', secondResult),
      ] },
    ],
    findings: [claim('Doma', 'Okno vybralo 28 lidí.', result),
      claim('V knihovně', 'Okno vybralo 18 lidí.', secondResult)],
    authorLimits: [],
    outsideLimits: [{ title: 'Místní výběr', text: 'Výsledek může ovlivnit výběr z jedné knihovny.',
      weight: 'střední', citations: [] }],
    editorial: 'Kam si sednout je občas zajímavější otázka než co číst.',
    impacts: [{ title: 'Pro knihovnu', text: 'Zkoumat světlo.' }, { title: 'Pro čtenáře', text: 'Všímat si prostředí.' }],
    questions: [{ title: 'Co bychom zkoumali dál?', text: 'Jak se mění volba místa podle denní doby?' }],
  };
}

const parts = [{ id: 1, label: 'Plný text', text: sourceText }];
const response = study => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(study) } }],
  usage: { prompt_tokens: 1000, completion_tokens: 500, cost: 0.0035 },
});

test('doložené hodnoty projdou, číslo z jiné pasáže a neexistující citace odpadnou', () => {
  const study = example();
  study.findings[1].text = 'Okno vybralo 28 lidí.';
  study.charts[0].points[1].value = '17';
  study.background[0].citations[0].excerpt = 'This quotation does not exist in the paper.';
  const verified = verifyStudy(study, { parts });
  assert.equal(verified.findings.length, 1);
  assert.equal(verified.charts.length, 1);
  assert.equal(verified.charts[0].points[1].value, 18);
  assert.equal(verified.background.length, 0);
});

test('přijme název vysázený malými písmeny přes dva řádky s odkazem na poznámku', () => {
  const source = { parts: [{ ...parts[0], text: sourceText.replace(title, 'reading with a\nview 1 / Alex Reed') }] };
  const study = example();
  assert.equal(verifyStudy(study, source).originalTitle, title);
});

test('neověřený název i nedoložený titulek vynechá, doložené shrnutí zachová', () => {
  const study = example();
  study.originalTitle = 'A Different Study Title';
  study.headline = 'Zjištění o 999 čtenářích';
  const source = { parts, url: 'https://example.test/paper' };
  const verified = verifyStudy(study, source);
  const html = renderPage(verified, source, { notices: [] }, { css: '', script: '' });
  assert.equal(verified.originalTitle, '');
  assert.match(html, /<h1>Shrnutí studie<\/h1>/);
  assert.match(html, /Název studie se nepodařilo ověřit/);
  assert.match(html, /<a href="https:\/\/example.test\/paper"[^>]*>Odkaz na studii<\/a>/);
  assert.match(html, /Doma dalo přednost oknu 28 čtenářů/);
  assert.doesNotMatch(html, /A Different Study Title|999 čtenářích/);
});

test('abstrakt a vymyšlené procento úvod nedoloží, zbytek může do HTML', () => {
  const study = example();
  study.lead.text = 'Pokus se týkal 999 čtenářů.';
  study.lead.citations[0].excerpt = abstract;
  const verified = verifyStudy(study, { parts });
  assert.equal(verified.lead, null);
  assert.deepEqual(verified.missingSections, ['úvod']);
  const html = renderPage(verified, {}, { notices: [] }, { css: '', script: '' });
  assert.match(html, /Částečné shrnutí/);
  assert.match(html, /Klíčová zjištění/);
  assert.doesNotMatch(html, /999 čtenářů/);

  study.lead.text = 'Doma dalo přednost oknu 28 procent čtenářů.';
  study.lead.citations[0].excerpt = result;
  assert.equal(verifyStudy(study, { parts }).lead, null);
});

test('najde citaci přes dělení slova a opraví chybnou stránku při jediné shodě', () => {
  const study = example();
  const resultPage = { id: 2, label: 'Str. 2 v PDF', text: 'Results\n' + result.replace('window', 'win‑\ndow') };
  const source = { parts: [{ ...parts[0], text: sourceText.replace(result, '') }, resultPage] };
  const verified = verifyStudy(study, source);
  assert.equal(verified.lead.citations[0].location, 'Str. 2 v PDF');
  assert.equal(verified.lead.citations[0].excerpt, result);
  source.parts.push({ ...resultPage, id: 3, label: 'Str. 3 v PDF' });
  assert.equal(verifyStudy(study, source).lead, null);
});

test('bez plného textu nebo doložených hlavních bloků HTML nevznikne', () => {
  const study = example();
  study.lead.citations[0].excerpt = 'This quotation does not appear in the document.';
  study.method = [];
  study.findings = [];
  study.charts = [];
  assert.throws(() => verifyStudy(study, { parts }), /ověřitelný doklad/);
  study.sourceStatus = 'incomplete';
  assert.throws(() => verifyStudy(study, { parts }), /celý text/);
});

test('stáhne veřejný text, ověří registr a sestaví offline HTML po jednom volání modelu', async () => {
  const calls = [];
  const study = example();
  study.headline += ' <em>test</em>';
  const paperUrl = 'https://example.test/paper';
  const outcome = await summarize(paperUrl, {
    model: DEFAULT_MODEL, apiKey: 'test-key', log: () => {},
    fetcher: async (url, options) => {
      calls.push(url);
      if (url === paperUrl) return new Response(sourceText, { headers: { 'content-type': 'text/plain' } });
      if (url.startsWith('https://api.crossref.org/works/')) return Response.json({ message: { type: 'journal-article',
        'container-title': ['Journal of Reading'], 'is-referenced-by-count': 1234, published: { 'date-parts': [[2015]] } } });
      if (url.startsWith('https://api.openalex.org/works/')) return Response.json({ doi: 'https://doi.org/10.5555/demo',
        citation_normalized_percentile: { is_in_top_10_percent: true },
        primary_location: { source: { id: 'https://openalex.org/S1', type: 'journal', is_in_doaj: true, listed_in: ['medline'] } } });
      if (url.startsWith('https://api.openalex.org/sources/')) return Response.json({ summary_stats: { '2yr_mean_citedness': 4.46 } });
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      const body = JSON.parse(options.body);
      assert.equal(body.model, DEFAULT_MODEL);
      assert.equal(body.provider.require_parameters, true);
      assert.equal(body.response_format.json_schema.strict, true);
      assert.match(body.messages[0].content, /Jak moc tomu věřit/);
      assert.equal(JSON.parse(body.messages[1].content).parts[0].text, sourceText.trim());
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      return response(study);
    },
  });
  assert.equal(calls.length, 5);
  assert.match(outcome.html, /Kde se lépe čte &lt;em&gt;test&lt;\/em&gt;/);
  assert.doesNotMatch(outcome.html, /(?:src\s*=\s*["']?|@import\s*|url\(\s*["']?)https?:\/\//i);
  assert.match(outcome.html, /kpi-value">28 čtenářů/);
  assert.match(outcome.html, /Článek v odborném časopise/);
  assert.match(outcome.html, /Journal of Reading\. Zařazení v databázi, která časopisy posuzuje: MEDLINE a DOAJ/);
  assert.match(outcome.html, /za dva roky: 4,5\./);
  assert.match(outcome.html, /1\s234 podle Crossrefu\. Patří k desetině/);
  assert.match(outcome.html, /předregistrace[\s\S]*?studie neuvádí/);
  if (process.env.PAPER_TEST_HTML) await writeFile(process.env.PAPER_TEST_HTML, outcome.html);
});

test('Neon a Sol dostanou stejné zadání i všechny původní bajty PDF', async () => {
  // Soubor je delší než jeden krok kódování a na konci vyžaduje doplnění base64.
  const bytes = Buffer.alloc(24_649, 0xff);
  bytes.write('%PDF-1.7');
  const source = { parts, pdf: new File([bytes], 'studie.pdf', { type: 'application/pdf' }) };
  const requests = [];
  for (const model of [DEFAULT_MODEL, 'openai/gpt-6.2-sol']) {
    await requestStudy({
      source, publication: { type: 'journal-article' }, model, apiKey: 'test-key', fetcher: async (url, options) => {
        assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
        requests.push(JSON.parse(options.body));
        return response(example());
      },
    });
  }

  const [{ model: neon, ...defaultRequest }, { model: sol, ...comparisonRequest }] = requests;
  assert.equal(neon, 'google/gemini-4-neon');
  assert.equal(sol, 'openai/gpt-6.2-sol');
  assert.deepEqual(defaultRequest, comparisonRequest);
  assert.equal(defaultRequest.max_tokens, 65_536);
  assert.equal(defaultRequest.max_tokens, MAX_OUTPUT_TOKENS);
  assert.deepEqual(defaultRequest.plugins, [{ id: 'file-parser', pdf: { engine: 'native' } }]);
  assert.match(defaultRequest.messages[0].content, /U tabulek se řiď originálem/);
  const [text, pdf] = defaultRequest.messages[1].content;
  assert.deepEqual(JSON.parse(text.text).parts, parts);
  assert.deepEqual(pdf, {
    type: 'file',
    file: { filename: 'studie.pdf', file_data: 'data:application/pdf;base64,' + bytes.toString('base64') },
  });
});

test('rozliší vyčerpaný rozpočet od chyby poskytovatele uvnitř odpovědi HTTP 200', async () => {
  const cases = [
    {
      payload: {
        id: 'gen-PDF-limit', provider: 'Google',
        choices: [{ finish_reason: 'length', native_finish_reason: 'MAX_TOKENS', message: { content: '{"lead":' } }],
        usage: { cost: 0.21 },
      },
      message: /vyčerpal limit výstupu.*gen-PDF-limit.*Google.*MAX_TOKENS.*0\.2100 USD/,
    },
    {
      payload: { id: 'gen-PDF-provider', error: { code: 502, message: 'Obsah poskytovatele se nezobrazuje.' } },
      message: /Poskytovatel modelu.*502.*gen-PDF-provider/,
    },
    {
      payload: { choices: [{ finish_reason: 'stop', message: { content: '{' } }] },
      message: /nečitelném formátu/,
    },
  ];
  for (const { payload, message } of cases) {
    let calls = 0;
    await assert.rejects(requestStudy({
      source: { parts }, publication: { type: '' }, model: DEFAULT_MODEL, apiKey: 'test-key',
      fetcher: async () => { calls++; return Response.json(payload); },
    }), error => {
      assert.match(error.message, message);
      assert.doesNotMatch(error.message, /Obsah poskytovatele/);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('stažený článek se neposílá modelu', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studie-test-'));
  try {
    const file = join(dir, 'studie.txt');
    await writeFile(file, sourceText);
    await assert.rejects(summarize(file, {
      model: DEFAULT_MODEL, apiKey: 'test-key', log: () => {},
      fetcher: async url => {
        assert.ok(url.startsWith('https://api.crossref.org/works/'));
        return Response.json({ message: { 'updated-by': [{ type: 'retraction', DOI: '10.5555/notice' }] } });
      },
    }), /stažení studie/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('namísto dřívějšího preprintu použije plný text vydané verze', async () => {
  const preprint = 'https://example.test/preprint';
  const published = 'https://doi.org/10.5555/published';
  const outcome = await summarize(preprint, {
    model: DEFAULT_MODEL, apiKey: 'test-key', log: () => {},
    fetcher: async (url, options) => {
      if (url === preprint || url === published) {
        const text = url === published ? sourceText.replace('10.5555/demo', '10.5555/published') : sourceText;
        return new Response(text, { headers: { 'content-type': 'text/plain' } });
      }
      if (url.endsWith('%2Fdemo')) return Response.json({ message: {
        type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: '10.5555/published' }] },
      } });
      if (url.endsWith('%2Fpublished')) return Response.json({ message: { type: 'journal-article' } });
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      const parts = JSON.parse(JSON.parse(options.body).messages[1].content).parts;
      assert.match(parts[0].text, /10\.5555\/published/);
      return response(example());
    },
  });
  assert.match(outcome.html, /Zpracována vydaná verze/);
  assert.match(outcome.html, /href="https:\/\/doi.org\/10\.5555\/published"/);
});

test('z HTML vydavatele čte článek a přeskočí skrytý text', async () => {
  const webpage = `<meta name="citation_doi" content="10.5555/demo"><main><article>
    <h1>${title}</h1><h2>Results</h2><p>${result}</p><div hidden>SECRET</div><script>SECRET</script>
    <p>${'A report from the research team. '.repeat(40)}</p></article></main>`;
  const source = await loadSource('https://example.test/article', async () =>
    new Response(webpage, { headers: { 'content-type': 'text/html' } }));
  assert.equal(source.doi, '10.5555/demo');
  assert.match(source.parts[1].text, /At home, 28 readers/);
  assert.doesNotMatch(source.parts[1].text, /SECRET/);
});

// Ověří jediné zjištění proti větě ve výsledcích studie.
function findingPasses(text, excerpt, sourceSentence = excerpt, before = 'Results\n') {
  const study = example();
  const citations = [{ part: 1, locator: '', excerpt, translation: '' }];
  study.lead = { text: 'Úvod bez čísel.', citations };
  study.findings = [{ title: '', text, citations }];
  Object.assign(study, { background: [], method: [], charts: [] });
  try {
    return verifyStudy(study, { parts: [{ id: 1, label: 'Plný text', text: before + sourceSentence }] }).findings.length === 1;
  } catch {
    return false;
  }
}

test('pozná stejné číslo v anglickém a českém zápisu', () => {
  const same = [
    ['Zapojilo se 12 345 lidí.', 'We enrolled 12,345 participants.'],
    ['Databáze má 1 234 567 záznamů.', 'The database holds 1,234,567 records.'],
    ['Hodnota p byla pod 0,001.', 'The effect was significant (p < .001).'],
    ['Korelace byla −0,32.', 'The correlation was weak (r = -.32).'],
    ['Lidé ve věku 18 až 65 let.', 'Adults aged 18-65 years were eligible.'],
    ['Souhlasilo 28 % lidí.', 'Overall, 28 per cent of people agreed.'],
    ['Zlepšení bylo mezi 21 a 89 %.', 'The interval is [21%, 89%].'],
    ['Zlepšení bylo 21 až 89 %.', 'It ranged from 21 to 89%.'],
    ['Průměr byl 3,5 bodu.', 'The mean score was 3.5 points.'],
  ];
  for (const [text, excerpt] of same) assert.ok(findingPasses(text, excerpt), text);

  const different = [
    ['Zapojilo se 28 lidí.', 'We enrolled 28,000 participants.'],
    ['Zapojilo se 12 346 lidí.', 'We enrolled 12,345 participants.'],
    ['Zapojilo se 1,234 lidí.', 'We enrolled 1,235 participants.'],
    ['Zlepšení bylo 21 až 89 %.', 'It ranged from 22 to 89%.'],
    ['Hodnota p byla pod 0,01.', 'The effect was significant (p < .001).'],
    ['Korelace byla 0,32.', 'The correlation was weak (r = -.32).'],
    ['Souhlasilo 28 % lidí.', 'Overall, 28 of the invited people agreed.'],
  ];
  for (const [text, excerpt] of different) assert.ok(!findingPasses(text, excerpt), text);
});

test('citaci najde i přes jinou sazbu a pod složeným nadpisem výsledků', () => {
  const plain = "The participants' first scores didn't change.";
  assert.ok(findingPasses('Skóre zůstalo stejné.', plain, 'The participants’ ﬁrst scores didn’t change.'));
  const headings = 'Abstract\nWe study reading.\nMaterials and Methods\nWe asked people.\n';
  assert.ok(findingPasses('Skóre zůstalo stejné.', plain, plain, headings + 'Results and Discussion\n'));
  assert.ok(findingPasses('Skóre zůstalo stejné.', plain, plain, 'Abstract\nWe study reading.\nIV. RESULTS\n'));
});

test('graf snese slovní jednotku procent a doložené číslo v názvu, vynechané bloky spočítá', () => {
  const study = example();
  const a = 'In group A 28% agreed after 12 weeks.';
  const b = 'In group B 18% agreed after 12 weeks.';
  const point = (label, value, excerpt) => ({ label, value, citations: [{ part: 1, locator: '', excerpt, translation: '' }] });
  const chart = title => ({ title, unit: '% účastníků', note: '', points: [point('A', '28', a), point('B', '18', b)] });
  study.charts = [chart('Souhlas po 12 týdnech'), chart('Souhlas po 13 týdnech')];
  study.editorial = 'V roce 1850 by se tomu divili.';
  study.authors = ['ALEX REED'];
  const verified = verifyStudy(study, { parts: [{ ...parts[0], text: sourceText.replace(result, `${result} ${a} ${b}`) }] });
  assert.deepEqual(verified.charts.map(item => item.title), ['Souhlas po 12 týdnech']);
  assert.equal(verified.editorial, '');
  assert.equal(verified.omitted, 2);
  assert.deepEqual(verified.authors, ['ALEX REED']);
});

test('najde DOI bez dvojtečky a u arXivu přizná preprint i odkaz na vydanou verzi', async () => {
  assert.equal(headerDoi('Title\nDOI 10.1007/s10734-012-9999-1\nAbstract'), '10.1007/s10734-012-9999-1');
  const publication = await checkPublication({ doi: '10.48550/arxiv.2006.10256' }, async url =>
    url.includes('crossref') ? new Response('', { status: 404 }) : Response.json({ data: { attributes: {
      types: { resourceTypeGeneral: 'Text' },
      relatedIdentifiers: [{ relationType: 'IsVersionOf', relatedIdentifierType: 'DOI', relatedIdentifier: '10.5555/vydano' }],
    } } }));
  assert.equal(publication.publishedDoi, '10.5555/vydano');
  publication.notices.push({ type: 'published_version', doi: publication.publishedDoi });
  const html = renderPage(verifyStudy(example(), { parts }), {}, publication, { css: '', script: '' });
  assert.match(html, /<p class="meta">Preprint, zatím bez doložené recenze<\/p>/);
  assert.match(html, /href="https:\/\/doi.org\/10\.5555\/vydano"[^>]*>vydaná verze/);
});

test('web načte arXiv přes PDF, které prohlížeč smí stáhnout', async () => {
  const { loadWebSource } = await import('../_site/zdroj-web.js');
  for (const input of ['https://arxiv.org/abs/1706.03762v5', '10.48550/arXiv.1706.03762v5']) {
    const calls = [];
    const source = await loadWebSource(input, async url => {
      calls.push(url);
      return new Response(sourceText.replace('DOI: 10.5555/demo', ''), { headers: { 'content-type': 'text/plain' } });
    });
    assert.deepEqual(calls.map(url => url.toLowerCase()), ['https://arxiv.org/pdf/1706.03762v5']);
    assert.match(source.parts[0].text, /28 readers/);
  }
});

test('posouzení bez citace vypadne a neověří se ani tvrzení, že studie mlčí o financování', () => {
  const study = example();
  const citation = [{ part: 1, locator: '', excerpt: recruitment, translation: '' }];
  study.appraisal = [
    { aspect: 'typ studie', verdict: 'slabina', text: 'Dotazník nedokáže příčinu.', citations: [] },
    { aspect: 'vzorek', verdict: 'neutrální', text: 'Oslovili 40 lidí.', citations: citation },
    { aspect: 'peníze a střet zájmů', verdict: 'studie neuvádí', text: '', citations: [] },
    { aspect: 'data a kód', verdict: 'netýká se', text: '', citations: [] },
  ];
  study.bottomLine = 'Platí to pro 99 % lidí.';
  const verified = verifyStudy(study, { parts: [{ ...parts[0], text: sourceText + '\nFunding\nThe library paid.' }] });
  assert.deepEqual(verified.appraisal.map(item => item.aspect), ['vzorek']);
  assert.equal(verified.bottomLine, '');
  assert.equal(verified.omitted, 3);
});

test('výsledky ze strukturovaného abstraktu nestačí jako doklad', () => {
  const sentence = 'Readers preferred the window seat.';
  const headings = 'Abstract\nMethods: We asked people.\nResults: ';
  assert.ok(!findingPasses('Okno vyhrálo.', sentence, sentence, headings));
  assert.ok(findingPasses('Okno vyhrálo.', sentence, sentence, headings + 'Good.\nIntroduction\nText.\nResults\n'));
});

test('když vydaná verze nejde načíst, zpracuje preprint a přizná to; stažená vydaná verze běh zastaví', async () => {
  for (const retracted of [false, true]) {
    const run = summarize('https://example.test/preprint', {
      model: DEFAULT_MODEL, apiKey: 'test-key', log: () => {},
      fetcher: async url => {
        if (url === 'https://example.test/preprint') return new Response(sourceText, { headers: { 'content-type': 'text/plain' } });
        if (url.endsWith('%2Fdemo')) return Response.json({ message: {
          type: 'posted-content', relation: { 'is-preprint-of': [{ 'id-type': 'doi', id: '10.5555/published' }] },
        } });
        if (url.includes('crossref') && url.endsWith('%2Fpublished')) return Response.json({ message: {
          type: 'journal-article', 'updated-by': retracted ? [{ type: 'retraction', DOI: '10.5555/notice' }] : [],
        } });
        if (url.includes('openrouter.ai')) return response(example());
        return new Response('', { status: 403 });
      },
    });
    if (retracted) await assert.rejects(run, /stažení studie/);
    else {
      const { html } = await run;
      assert.match(html, /Shrnutí vychází z preprintu/);
      assert.match(html, /10\.5555\/published"[^>]*>vydaná verze/);
      assert.match(html, /Preprint, zatím bez doložené recenze/);
    }
  }
});

test('z Europe PMC složí oddíly, tabulku i financování a vynechá literaturu', async () => {
  const xml = `<?xml version="1.0"?><article><front><article-meta><title-group><article-title>${title}</article-title></title-group>
    <abstract><sec><title>Results</title><p>${abstract}</p></sec></abstract></article-meta></front>
    <body><sec><title>Results</title><p>${result} p &lt; .05 ${'A report from the research team. '.repeat(40)}</p>
    <table-wrap><caption><title>Seats</title></caption><table><tr><th>Home</th><td>28</td></tr></table></table-wrap></sec></body>
    <back><ack><title>Funding</title><p>The library paid.</p></ack><ref-list><title>References</title><ref>SECRET</ref></ref-list></back></article>`;
  const source = await fromEuropePmc('https://journals.plos.org/plosone/article?id=10.5555/demo', async url =>
    url.includes('search?') ? Response.json({ resultList: { result: [{ pmcid: 'PMC1', doi: '10.5555/demo' }] } }) : new Response(xml));
  assert.deepEqual(source.parts.map(part => part.label), ['Údaje o článku', 'Abstract', 'Results', 'Funding']);
  assert.match(source.parts[2].text, /p < \.05/);
  assert.match(source.parts[2].text, /Home\s*\|\s*28/);
  assert.doesNotMatch(JSON.stringify(source.parts), /SECRET/);
  assert.equal(source.doi, '10.5555/demo');
});

test('na první straně PDF najde DOI pod abstraktem i razítko arXivu, nejasné případy nehádá', () => {
  const page = 'Title\nAbstract\nText https://doi.org/10.1371/journal.\npone.0185809\nPLOS ONE | https://doi.org/10.1371/journal.pone.0185809 October';
  assert.deepEqual(pdfDoi(page), { doi: '10.1371/journal.pone.0185809', doiGuessed: true });
  assert.deepEqual(pdfDoi('Title\nAbstract\narXiv:2302.06590v1 [cs.SE] 13 Feb 2023'), { doi: '10.48550/arxiv.2302.06590' });
  assert.deepEqual(pdfDoi(page + '\nhttps://doi.org/10.5555/jina'), { doi: '' });
  assert.ok(titleMatches('Reading with a <i>View</i> ', { parts }));
  assert.ok(!titleMatches('A Different Study Title', { parts }));
});

test('dlouhý text zpracuje až po potvrzení, příliš dlouhý odmítne s počtem znaků', async () => {
  const run = async (length, confirmLong) => {
    let asked = 0;
    const result = summarize('https://example.test/dlouha', {
      model: DEFAULT_MODEL, apiKey: 'test-key', log: () => {},
      confirmLong: () => { asked++; return confirmLong; },
      fetcher: async url => {
        if (url.includes('example.test')) return new Response(sourceText.padEnd(length, ' dlouhý text'), { headers: { 'content-type': 'text/plain' } });
        if (url.includes('openrouter.ai')) {
          assert.ok(confirmLong, 'Bez souhlasu se model nesmí volat.');
          return response(example());
        }
        return new Response('', { status: 404 });
      },
    });
    return { error: await result.then(() => '', error => error.message), asked };
  };
  assert.equal((await run(5_000, true)).asked, 0);
  assert.deepEqual(await run(600_000, true), { error: '', asked: 1 });
  assert.match((await run(600_000, false)).error, /nic neposlalo/);
  assert.match((await run(1_300_000, true)).error, /nejvýš 1\s200\s000/);
});
