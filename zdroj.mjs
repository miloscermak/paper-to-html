import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromEuropePmc } from './europepmc.mjs';
import { doiFrom, doiUrl, enoughText, headerDoi, NO_TEXT, pdfDoi, publicUrl, validateSource } from './publikace.mjs';

const MAX_FILE = 25 * 1024 * 1024;
const MAX_OUTPUT = 5_000_000;

async function run(program, args, input) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30_000);
    let output = '';
    let error = '';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > MAX_OUTPUT) child.kill('SIGKILL');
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

async function fromPdf(data, { filename = 'studie.pdf', url = '' } = {}) {
  // Bez přepínače -layout, ten u sazby do sloupců prokládá věty textem ze sousedního sloupce.
  const text = await run('pdftotext', ['-enc', 'UTF-8', '-', '-'], data);
  const pages = text.split('\f').map((page, index) => ({ label: `Str. ${index + 1} v PDF`, text: page.trim() }));
  return {
    parts: pages.filter(page => page.text), url, ...pdfDoi(pages[0].text),
    pdf: new File([data], filename, { type: 'application/pdf' }),
  };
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
    const pdf = await fromPdf(data, { url: resolvedUrl });
    return { ...pdf, doi: doi || arxivDoi || pdf.doi, doiGuessed: !doi && !arxivDoi && pdf.doiGuessed, publishedDoi: arxivDoi ? pdf.doi : '' };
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
          doiGuessed: !doi && !arxivDoi && !articleDoi && pdf.doiGuessed,
          publishedDoi: arxivId ? articleDoi || pdf.publishedDoi : '' };
      }
    } catch (error) {
      if (!parts.length) throw error;
    }
  }
  return { parts, url: resolvedUrl, doi: doi || arxivDoi || articleDoi, publishedDoi: arxivId ? articleDoi : '' };
}

export async function loadSource(input, fetcher = fetch) {
  let source;
  const url = publicUrl(input) || (doiFrom(input) && doiUrl(doiFrom(input)));
  if (url) {
    try {
      source = await fromEuropePmc(url, fetcher) || await fromUrl(url, fetcher);
    } catch (error) {
      const reason = error.name === 'TimeoutError' ? 'Zdroj neodpověděl včas.' : error.message;
      throw new Error(`${NO_TEXT} ${reason}`);
    }
  } else {
    const file = resolve(input);
    if ((await stat(file)).size > MAX_FILE) throw new Error('Soubor je větší než 25 MB.');
    const extension = extname(input).toLowerCase();
    if (extension === '.pdf') source = await fromPdf(await readFile(file), { filename: basename(file) });
    else if (['.txt', '.md'].includes(extension)) source = plainSource(await readFile(file));
    else throw new Error('Použij PDF, TXT, Markdown, DOI nebo veřejný odkaz.');
  }

  return validateSource(source);
}
