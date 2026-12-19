import { fromEuropePmc } from './europepmc.mjs';
import { doiFrom, doiUrl, enoughText, headerDoi, NO_TEXT, pdfDoi, publicUrl, validateSource } from './publikace.mjs';

const MAX_FILE = 25 * 1024 * 1024;
const pdfAssets = new URL('./pdfjs/', import.meta.url);
const webUrl = (value, base) => {
  const url = publicUrl(value, base);
  return url.startsWith('https://') ? url : '';
};

async function readPdf(pdfFile, url = '') {
  const { getDocument, GlobalWorkerOptions } = await import('./pdfjs/pdf.mjs');
  GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', pdfAssets).href;
  const loading = getDocument({
    data: new Uint8Array(await pdfFile.arrayBuffer()),
    cMapUrl: new URL('cmaps/', pdfAssets).href,
    standardFontDataUrl: new URL('standard_fonts/', pdfAssets).href,
    useWasm: false,
  });
  try {
    const pdf = await loading.promise;
    const parts = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      const text = content.items.map(item => item.str === undefined ? '' : item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      if (text) parts.push({ label: `Str. ${index} v PDF`, text });
      page.cleanup();
    }
    return { parts, url, ...pdfDoi(parts[0]?.text || ''), pdf: pdfFile };
  } catch (error) {
    throw new Error(error.name === 'PasswordException'
      ? 'PDF je chráněné heslem. Ulož kopii bez hesla a vlož ji znovu.' : 'PDF se nepodařilo přečíst. Soubor může být poškozený.');
  } finally {
    await loading.destroy();
  }
}

function fromText(text, url = '') {
  return { parts: [{ label: 'Plný text', text: text.trim() }], url, doi: headerDoi(text) };
}

async function responseBytes(response) {
  let size = 0;
  const chunks = [];
  // Starší Safari neumí procházet tělo odpovědi cyklem for await.
  const reader = response.body.getReader();
  for (let { done, value: chunk } = await reader.read(); !done; { done, value: chunk } = await reader.read()) {
    size += chunk.length;
    if (size > MAX_FILE) {
      await reader.cancel();
      throw new Error('Zdroj přesahuje limit 25 MB.');
    }
    chunks.push(chunk);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

function readHtml(html) {
  // Obsah šablony zůstane mimo živý dokument a nenačítá jeho obrázky ani skripty.
  const template = document.createElement('template');
  template.innerHTML = html;
  const content = template.content;
  const doi = doiFrom(content.querySelector('meta[name="citation_doi" i]')?.content);
  const linkedPdf = content.querySelector('meta[name="citation_pdf_url" i]')?.content;
  const body = content.querySelector('[itemprop="articleBody"], article')
    || content.querySelector('main, [role="main"]');
  if (!body) return { parts: [], doi, linkedPdf };
  body.querySelectorAll('script, style, template, nav, aside, footer, [hidden], [aria-hidden="true"]').forEach(node => node.remove());
  const parts = [];
  let part = { label: '', text: '' };
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement.closest('h1,h2,h3,h4,h5,h6')) part.text += node.textContent;
    } else if (/^H[1-6]$/.test(node.tagName)) {
      if (part.text.trim()) parts.push({ ...part, text: part.text.trim() });
      const label = node.textContent.trim();
      part = { label, text: label + '\n' };
    } else if (/^(P|DIV|LI|BR|TR|CAPTION|FIGCAPTION|SECTION)$/.test(node.tagName)) {
      part.text += '\n';
    } else if (/^(TH|TD)$/.test(node.tagName)) {
      part.text += '  |  ';
    }
  }
  if (part.text.trim()) parts.push({ ...part, text: part.text.trim() });
  return { parts, doi, linkedPdf };
}

// Stránky arXivu prohlížeči čtení zakazují, samotná PDF ho povolují.
function arxivPdf(url) {
  const id = url.match(/^https:\/\/doi\.org\/10\.48550\/arxiv\.(.+)$/i)?.[1]
    || url.match(/^https:\/\/(?:www\.)?arxiv\.org\/(?:abs|html|pdf)\/([^?#]+)/i)?.[1];
  return id ? 'https://arxiv.org/pdf/' + id.replace(/\.pdf$/i, '') : '';
}

async function download(url, fetcher, allowLinkedPdf = true) {
  const response = await fetcher(url, { credentials: 'omit', signal: AbortSignal.timeout(25_000) });
  if (!response.ok || !response.body) throw new Error(`Zdroj odpověděl kódem ${response.status}.`);
  const data = await responseBytes(response);
  const resolved = response.url || url;
  const type = response.headers.get('content-type') || '';
  const doi = doiFrom(url);
  const page = new URL(resolved);
  const arxiv = page.hostname === 'arxiv.org' && page.pathname.match(/^\/pdf\/(.+)$/);
  const arxivDoi = arxiv ? doiFrom('10.48550/arXiv.' + arxiv[1].replace(/(?:v\d+)?(?:\.pdf)?$/, '')) : '';
  if (new TextDecoder().decode(data.subarray(0, 5)) === '%PDF-') {
    const pdf = await readPdf(new File([data], 'studie.pdf', { type: 'application/pdf' }), resolved);
    return { ...pdf, doi: doi || arxivDoi || pdf.doi, doiGuessed: !doi && !arxivDoi && pdf.doiGuessed, publishedDoi: arxiv ? pdf.doi : '' };
  }
  const text = new TextDecoder().decode(data);
  if (type.startsWith('text/plain')) return fromText(text, resolved);
  const article = readHtml(text);
  const pdfUrl = article.linkedPdf ? webUrl(article.linkedPdf, resolved) : '';
  const articleDoi = doi || article.doi;
  if (allowLinkedPdf && pdfUrl && pdfUrl !== resolved) {
    try {
      const pdf = await download(pdfUrl, fetcher, false);
      if (enoughText(pdf)) return { ...pdf, url: resolved, doi: articleDoi || pdf.doi, doiGuessed: !articleDoi && pdf.doiGuessed };
    } catch (error) {
      if (!enoughText(article)) throw error;
    }
  }
  return { parts: article.parts, url: resolved, doi: articleDoi };
}

export async function loadWebSource(input, fetcher = fetch) {
  if (input instanceof File) {
    if (input.size > MAX_FILE) throw new Error('Soubor přesahuje limit 25 MB.');
    if (/\.pdf$/i.test(input.name)) return validateSource(await readPdf(input));
    if (/\.(txt|md)$/i.test(input.name)) return validateSource(fromText(await input.text()));
    throw new Error('Použij soubor PDF, TXT nebo Markdown.');
  }
  if (typeof input === 'object' && typeof input?.text === 'string') return validateSource(fromText(input.text));
  const doi = doiFrom(input);
  const url = doi ? doiUrl(doi) : webUrl(input);
  if (!url) throw new Error('Zadej DOI nebo veřejný odkaz začínající na https://.');
  let source;
  try {
    const arxiv = arxivPdf(url);
    source = (!arxiv && await fromEuropePmc(url, fetcher)) || await download(arxiv || url, fetcher);
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Zdroj neodpověděl včas. Stáhni PDF a nahraj ho ze souboru.');
    throw new Error(error instanceof TypeError ? 'Prohlížeč nemohl otevřít odkaz. Stáhni PDF a nahraj ho ze souboru.' : `${NO_TEXT} ${error.message}`);
  }
  return validateSource(source);
}
