import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_MODEL, MAX_OUTPUT_TOKENS, requestStudy, verifyStudy } from '../obsah.mjs';
import { summarize } from '../sumarizuj.mjs';
import { checkPublication, headerDoi } from '../publikace.mjs';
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
    publication: '', date: '', publicationKind: 'stav recenze neověřen',
    headline: 'Kde se lépe čte',
    lead: claim('', 'Doma dalo přednost oknu 28 čtenářů.', result),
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
      if (url.startsWith('https://api.crossref.org/works/')) return Response.json({ message: { type: 'journal-article' } });
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      const body = JSON.parse(options.body);
      assert.equal(body.model, DEFAULT_MODEL);
      assert.equal(body.provider.require_parameters, true);
      assert.equal(body.response_format.json_schema.strict, true);
      assert.ok(body.messages[0].content.includes('Paper-to-html'));
      assert.equal(JSON.parse(body.messages[1].content).parts[0].text, sourceText.trim());
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      return response(study);
    },
  });
  assert.equal(calls.length, 3);
  assert.match(outcome.html, /Kde se lépe čte &lt;em&gt;test&lt;\/em&gt;/);
  assert.doesNotMatch(outcome.html, /(?:src\s*=\s*["']?|@import\s*|url\(\s*["']?)https?:\/\//i);
  assert.match(outcome.html, /href="#graf-2"/);
  assert.match(outcome.html, /Crossref/);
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
      source, publication: { type: 'journal-article' }, methodology: 'Metodika paper-to-html',
      model, apiKey: 'test-key', fetcher: async (url, options) => {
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
  assert.match(defaultRequest.messages[0].content, /Při čtení tabulek se řiď originálem/);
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
      source: { parts }, publication: { type: '' }, methodology: 'Metodika', model: DEFAULT_MODEL, apiKey: 'test-key',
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
    ['Průměr byl 3,5 bodu.', 'The mean score was 3.5 points.'],
  ];
  for (const [text, excerpt] of same) assert.ok(findingPasses(text, excerpt), text);

  const different = [
    ['Zapojilo se 28 lidí.', 'We enrolled 28,000 participants.'],
    ['Zapojilo se 12 346 lidí.', 'We enrolled 12,345 participants.'],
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
  assert.equal(publication.publishedDoi, '');
  const study = { ...example(), publicationKind: 'recenzovaná studie' };
  const html = renderPage(verifyStudy(study, { parts }), {}, publication, { css: '', script: '' });
  assert.match(html, /<p class="meta">preprint<\/p>/);
  assert.match(html, /href="https:\/\/doi.org\/10\.5555\/vydano"[^>]*>vydaná verze/);
  assert.doesNotMatch(html, /recenzovaná studie/);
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
