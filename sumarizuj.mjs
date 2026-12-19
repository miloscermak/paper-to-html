import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_MODEL } from './obsah.mjs';
import { doiFrom } from './publikace.mjs';
import { fileName, summarizeSource } from './zpracovani.mjs';
import { loadSource } from './zdroj.mjs';

const help = `Vědci zjistili · paper-to-html

  node sumarizuj.mjs ZDROJ [--doi DOI] [--model MODEL] [--vystup SOUBOR]

Zdrojem může být PDF, TXT, Markdown, DOI nebo veřejná adresa studie.
Výsledkem je samostatné HTML ve složce vystupy. Klíč patří do souboru .env.
`;

export async function summarize(input, { log = console.error, ...options } = {}) {
  const [css, script] = await Promise.all(
    ['vzhled.css', 'interakce.js'].map(file => readFile(new URL(file, import.meta.url), 'utf8')),
  );
  return summarizeSource(input, { confirmLong: message => { log(message); return true; }, ...options, log, loadSource, assets: { css, script } });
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
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error('Doplň OPENROUTER_API_KEY do souboru .env. Postup je v README.');
  const doi = doiFrom(values.doi);
  if (values.doi && !doi) throw new Error('Zkontroluj formát DOI. Má začínat číslem 10.');
  if (values.vystup && !/\.html$/i.test(values.vystup)) throw new Error('Výstupní soubor musí mít příponu .html.');
  // Kontrola předem, aby placené zpracování neskončilo bez uloženého souboru.
  if (values.vystup && existsSync(resolve(values.vystup))) throw new Error('Výstupní soubor už existuje. Zvol jiný název.');
  const dir = values.vystup ? dirname(resolve(values.vystup)) : fileURLToPath(new URL('./vystupy/', import.meta.url));
  await mkdir(dir, { recursive: true });
  const model = values.model || process.env.PAPER_MODEL || DEFAULT_MODEL;
  const { html, study, usage } = await summarize(positionals[0], { doi, model, apiKey });
  if (study.omitted) console.error(`Vynechané položky nebo citace bez ověřitelné opory: ${study.omitted}.`);
  if (study.missingSections.length) console.error(`Částečné shrnutí. Chybí doklady pro části ${study.missingSections.join(', ')}.`);
  if (!study.originalTitle) console.error('Název studie ověř před sdílením podle originálu.');
  const baseName = fileName(study.originalTitle || study.headline);
  let destination = values.vystup ? resolve(values.vystup) : resolve(dir, baseName + '.html');

  // Zápis přes wx chrání už hotový výstup i při souběžných spuštěních.
  for (let index = 2; ; index++) {
    try {
      await writeFile(destination, html, { flag: 'wx' });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      destination = values.vystup ? resolve(values.vystup).replace(/\.html$/i, `-${index}.html`) : resolve(dir, `${baseName}-${index}.html`);
    }
  }
  if (usage) {
    const price = Number.isFinite(usage.cost) ? ` · $${usage.cost.toFixed(4)}` : '';
    console.error(`Tokeny: ${usage.prompt_tokens} vstup, ${usage.completion_tokens} výstup${price}`);
  }
  console.log(destination);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
