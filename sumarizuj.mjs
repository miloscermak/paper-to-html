import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_MODEL, requestStudy, verifyStudy } from './obsah.mjs';
import { renderPage } from './stranka.mjs';
import { checkPublication, doiFrom, doiUrl, loadSource } from './zdroj.mjs';

const help = `Vědci zjistili · paper-to-html

  node sumarizuj.mjs ZDROJ [--doi DOI] [--model MODEL] [--vystup SOUBOR]

Zdrojem může být PDF, TXT, Markdown, DOI nebo veřejná adresa studie.
Výsledkem je samostatné HTML ve složce vystupy. Klíč patří do souboru .env.
`;

function fileName(title) {
  return title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 90).replace(/-+$/, '') || 'studie';
}

export async function summarize(input, { doi, model, apiKey, fetcher = fetch, log = console.error } = {}) {
  const methodology = await readFile(new URL('./metodika.md', import.meta.url), 'utf8');
  log('Načítám plný text studie…');
  let source = await loadSource(input, fetcher);
  if (doi && source.doi && source.doi !== doi) {
    throw new Error(`DOI v souboru (${source.doi}) se liší od zadaného DOI (${doi}).`);
  }
  source.doi = doi || source.doi;
  log('Ověřuji publikační záznam…');
  let publication = await checkPublication(source, fetcher);

  function assertNotRetracted() {
    const retraction = publication.notices.find(notice => /retract|withdraw/i.test(notice.type));
    if (retraction) {
      throw new Error('Registr eviduje stažení studie.' + (retraction.doi ? ' Oznámení ' + doiUrl(retraction.doi) : ''));
    }
  }

  assertNotRetracted();
  if (publication.publishedDoi) {
    const publishedUrl = doiUrl(publication.publishedDoi);
    log(`Registr uvádí vydanou verzi ${publishedUrl}. Načítám její text…`);
    try {
      const published = await loadSource(publishedUrl, fetcher);
      source = { ...published, doi: publication.publishedDoi };
    } catch {
      throw new Error(`Vydaná verze je na ${publishedUrl}, celý text se nepodařilo načíst. Použij její PDF.`);
    }
    publication = { ...await checkPublication(source, fetcher), usedPublished: true };
    assertNotRetracted();
  }

  log(`Zpracovávám studii přes ${model}…`);
  const { study, usage } = await requestStudy({ source, publication, methodology, model, apiKey, fetcher });
  const verified = verifyStudy(study, source);
  return { html: renderPage(verified, source, publication), study: verified, usage };
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { help: { type: 'boolean', short: 'h' }, doi: { type: 'string' },
      model: { type: 'string' }, vystup: { type: 'string' } },
    allowPositionals: true,
  });
  if (values.help || !process.argv.slice(2).length) {
    console.log(help);
    return;
  }
  if (positionals.length !== 1) throw new Error('Zadej jeden zdroj. Cestu s mezerami uzavři do uvozovek.');
  try {
    process.loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('Doplň OPENAI_API_KEY do souboru .env. Postup je v README.');
  const doi = doiFrom(values.doi);
  if (values.doi && !doi) throw new Error('Zkontroluj formát DOI. Má začínat číslem 10.');
  if (values.vystup && !/\.html$/i.test(values.vystup)) throw new Error('Výstupní soubor musí mít příponu .html.');
  const model = values.model || process.env.PAPER_MODEL || DEFAULT_MODEL;
  const { html, study, usage } = await summarize(positionals[0], { doi, model, apiKey });
  if (study.omitted) console.error(`Vynechané položky nebo citace bez ověřitelné opory: ${study.omitted}.`);
  const dir = fileURLToPath(new URL('./vystupy/', import.meta.url));
  let destination = values.vystup ? resolve(values.vystup) : resolve(dir, fileName(study.originalTitle) + '.html');
  if (!values.vystup) await mkdir(dir, { recursive: true });

  // Zápis přes wx chrání už hotový výstup i při souběžných spuštěních.
  for (let index = 2; ; index++) {
    try {
      await writeFile(destination, html, { flag: 'wx' });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (values.vystup) throw new Error(`Soubor už existuje. Zvol jiný název než ${destination}.`);
      destination = resolve(dir, `${fileName(study.originalTitle)}-${index}.html`);
    }
  }
  if (usage) {
    const price = model === DEFAULT_MODEL && usage.input_tokens <= 272_000
      ? ` · odhad $${((usage.input_tokens + 5 * usage.output_tokens) / 1_000_000).toFixed(3)}` : '';
    console.error(`Tokeny: ${usage.input_tokens} vstup, ${usage.output_tokens} výstup${price}`);
  }
  console.log(destination);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
