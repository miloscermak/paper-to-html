import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE = 25 * 1024 * 1024;
const MAX_TEXT = 350_000;
const NO_TEXT = 'Celý text studie se nepodařilo načíst. Zkus PDF s textovou vrstvou nebo plný text v TXT.';

export function publicUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

export function doiFrom(value = '') {
  const doi = value.trim().replace(/^doi:\s*/i, '')
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  return /^10\.\d{4,9}\/[^\s<>"]+$/i.test(doi) ? doi.toLowerCase() : '';
}

export function doiUrl(doi) {
  return 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/');
}

function headerDoi(text) {
  const header = text.split(/^\s*(?:abstract|abstrakt|souhrn|introduction|úvod)\b/im)[0].slice(0, 2500);
  const match = header.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|\bdoi\s*:\s*)(10\.\d{4,9}\/[^\s<>"]+)/i);
  return doiFrom(match?.[1]?.replace(/[.,;]+$/, ''));
}

async function run(program, args, input) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000);
    let output = '';
    let error = '';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > MAX_TEXT * 12) child.kill('SIGKILL');
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(-4000); });
    child.stdin.on('error', () => {});
    child.on('error', cause => {
      clearTimeout(timeout);
      reject(new Error(cause.code === 'ENOENT' ? `Chybí příkaz ${program}. Instalace je v README.` : cause.message));
    });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code === 0) resolveRun(output);
      else reject(new Error(`Příkaz ${program} text nepřečetl. ${error.trim()}`.trim()));
    });
    child.stdin.end(input);
  });
}

async function fromPdf(file, url = '', doi = '') {
  const text = await run('pdftotext', ['-layout', '-enc', 'UTF-8', resolve(file), '-']);
  const pages = text.split('\f').map((page, index) => ({ label: `Str. ${index + 1} v PDF`, text: page.trim() }));
  return { parts: pages.filter(page => page.text), url, doi: headerDoi(text) || doi };
}

async function download(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`Zdroj odpověděl kódem ${response.status}.`);
  if (!response.body) throw new Error('Zdroj poslal prázdnou odpověď.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_FILE) throw new Error('Zdroj je větší než 25 MB.');
    chunks.push(chunk);
  }
  return { data: Buffer.concat(chunks), type: response.headers.get('content-type') || '', url: response.url || url };
}

async function fromDownloadedPdf(data, url, doi) {
  const dir = await mkdtemp(join(tmpdir(), 'paper-to-html-'));
  try {
    const path = join(dir, 'studie.pdf');
    await writeFile(path, data);
    return await fromPdf(path, url, doi);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function plainSource(data, url = '') {
  const text = data.toString('utf8').trim();
  return { parts: [{ label: 'Plný text', text }], url, doi: headerDoi(text) };
}

async function fromUrl(url, fetcher, allowPdfLink = true) {
  const { data, type, url: resolvedUrl } = await download(url, fetcher);
  const doi = doiFrom(url);
  const pageUrl = new URL(resolvedUrl);
  const arxivId = pageUrl.hostname === 'arxiv.org' && pageUrl.pathname.match(/^\/(?:abs|pdf)\/(.+)$/)?.[1];
  const arxivDoi = arxivId ? doiFrom('10.48550/arXiv.' + arxivId.replace(/(?:v\d+)?(?:\.pdf)?$/, '')) : '';
  if (data.subarray(0, 5).toString() === '%PDF-') {
    const pdf = await fromDownloadedPdf(data, resolvedUrl, doi);
    return arxivDoi ? { ...pdf, doi: arxivDoi, publishedDoi: pdf.doi } : pdf;
  }
  if (type.startsWith('text/plain')) return plainSource(data, resolvedUrl);
  const { metadata, sections } = JSON.parse(await run('python3', [fileURLToPath(new URL('./html_source.py', import.meta.url))], data));
  const articleDoi = doiFrom(metadata.citation_doi?.[0]);
  const pdfUrl = metadata.citation_pdf_url?.[0];
  const linkedPdf = publicUrl(pdfUrl || (arxivId ? '/pdf/' + arxivId : ''), resolvedUrl);
  const parts = sections.article.length ? sections.article : sections.main;
  if (allowPdfLink && linkedPdf && linkedPdf !== resolvedUrl) {
    try {
      const pdf = await fromUrl(linkedPdf, fetcher, false);
      if (enoughText(pdf)) {
        return { ...pdf, url: resolvedUrl, doi: doi || arxivDoi || articleDoi || pdf.doi,
          publishedDoi: arxivId ? articleDoi || pdf.publishedDoi : '' };
      }
    } catch (error) {
      if (!parts.length) throw error;
    }
  }
  return { parts, url: resolvedUrl, doi: doi || arxivDoi || articleDoi, publishedDoi: arxivId ? articleDoi : '' };
}

function enoughText(source) {
  return source.parts.reduce((size, part) => size + part.text.length, 0) >= 1000;
}

export async function loadSource(input, fetcher = fetch) {
  let source;
  const url = publicUrl(input) || (doiFrom(input) && doiUrl(doiFrom(input)));
  if (url) {
    try {
      source = await fromUrl(url, fetcher);
    } catch (error) {
      throw new Error(`${NO_TEXT} ${error.message}`);
    }
  } else {
    const file = resolve(input);
    if ((await stat(file)).size > MAX_FILE) throw new Error('Soubor je větší než 25 MB.');
    const extension = extname(input).toLowerCase();
    if (extension === '.pdf') source = await fromPdf(file);
    else if (['.txt', '.md'].includes(extension)) source = plainSource(await readFile(file));
    else throw new Error('Použij PDF, TXT, Markdown, DOI nebo veřejný odkaz.');
  }

  if (!enoughText(source)) throw new Error(NO_TEXT);
  if (source.parts.reduce((size, part) => size + part.text.length, 0) > MAX_TEXT) {
    throw new Error('Text je příliš dlouhý pro jeden běh. Použij soubor do 350 000 znaků.');
  }
  source.parts = source.parts.map((part, index) => ({ ...part, id: index + 1 }));
  return source;
}

async function recordAt(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Registr je nedostupný.');
  return response.json();
}

export async function checkPublication(source, fetcher = fetch) {
  const { doi, publishedDoi: directVersion } = source;
  const version = directVersion && directVersion !== doi ? directVersion : '';
  const result = { notices: [], publishedDoi: version, type: '', status: '' };
  if (!doi) return { ...result, status: 'Kontrola registrů potřebuje DOI.' };

  try {
    const path = encodeURIComponent(doi);
    const crossref = (await recordAt('https://api.crossref.org/works/' + path, fetcher))?.message;
    if (crossref) {
      const notices = crossref['updated-by'] || [];
      const published = (crossref.relation?.['is-preprint-of'] || [])
        .find(item => item['id-type'] === 'doi' && doiFrom(item.id) && doiFrom(item.id) !== doi);
      return {
        notices: notices.map(notice => ({ type: notice.type || notice.label || 'aktualizace', doi: doiFrom(notice.DOI) })),
        publishedDoi: version || doiFrom(published?.id),
        type: crossref.type || '',
        status: notices.length ? 'Crossref eviduje aktualizaci této práce.' : 'V záznamu Crossref není uvedena aktualizace.',
      };
    }

    const data = (await recordAt('https://api.datacite.org/dois/' + path, fetcher))?.data?.attributes;
    if (!data) return { ...result, status: 'DOI se v Crossrefu ani DataCite nepodařilo dohledat.' };
    const published = data.relatedIdentifiers?.find(item =>
      item.relationType === 'IsPreprintOf' && item.relatedIdentifierType === 'DOI'
      && doiFrom(item.relatedIdentifier) && doiFrom(item.relatedIdentifier) !== doi);
    return {
      ...result,
      publishedDoi: version || doiFrom(published?.relatedIdentifier),
      type: data.types?.resourceTypeGeneral || '',
      status: 'DOI je v DataCite. Opravy a stažení u vydavatele zůstávají k ověření.',
    };
  } catch {
    return { ...result, status: 'Registr DOI právě neodpověděl. Stav publikace zůstává k ověření.' };
  }
}
