import { doiFrom, enoughText } from './publikace.mjs';

const API = 'https://www.ebi.ac.uk/europepmc/webservices/rest/';

// Europe PMC je volný archiv hlavně biomedicínských prací. Na rozdíl od vydavatelů dovoluje čtení z prohlížeče.
function query(input) {
  const pmcid = input.match(/\bPMC\d+\b/i)?.[0];
  if (pmcid) return `PMCID:${pmcid.toUpperCase()}`;
  const pmid = input.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i)?.[1];
  if (pmid) return `EXT_ID:${pmid} AND SRC:MED`;
  const nature = input.match(/nature\.com\/articles\/([\w-]+)/i)?.[1];
  let address = input;
  try {
    address = decodeURIComponent(input);
  } catch { /* Adresa s volně použitým znakem procent zůstane beze změny. */ }
  const doi = nature ? '10.1038/' + nature
    : doiFrom(address.match(/\b10\.\d{4,9}\/[^\s<>"?#&]+/)?.[0]?.replace(/\/(?:full|pdf|abstract|epdf|html)$/i, ''));
  return doi ? `DOI:"${doi}"` : '';
}

const skipped = new Set(['ref-list', 'tex-math', 'journal-meta', 'permissions', 'article-id', 'article-categories',
  'kwd-group', 'contrib-id', 'history', 'pub-date', 'pub-history', 'counts', 'role', 'custom-meta-group', 'object-id', 'self-uri']);
const breaks = new Set(['p', 'title', 'sec', 'tr', 'list-item', 'caption', 'break', 'table-wrap', 'fig', 'fn',
  'article-title', 'contrib', 'aff', 'surname', 'funding-statement']);
const titled = new Set(['sec', 'app', 'ack', 'notes', 'fn-group']);
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (match, hex, decimal, name) =>
  name ? entities[name] ?? match : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)));

export function readArticleXml(xml) {
  const parts = [];
  const open = (label, text = '') => parts.push({ label, text });
  const stack = [];
  let skipping = 0;
  let title = null;
  for (const [token, closing, name, selfClosing] of xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '')
    .matchAll(/<(\/?)([\w:-]+)[^>]*?(\/?)>|[^<]+/g)) {
    if (!name) {
      if (skipping || !parts.length) continue;
      if (title === null) parts.at(-1).text += decode(token);
      else title += decode(token);
      continue;
    }
    if (closing) {
      stack.pop();
      if (skipped.has(name)) skipping--;
      else if (name === 'title' && title !== null) {
        const label = title.replace(/\s+/g, ' ').trim();
        title = null;
        open(label, label + '\n');
      } else if (breaks.has(name) && parts.length) parts.at(-1).text += '\n';
      // Text za souhrnem patří zase k úvodním údajům, jinak by splynul s abstraktem.
      if (name === 'abstract' || name === 'trans-abstract') open('Údaje o článku');
      continue;
    }
    if (name === 'front') open('Údaje o článku');
    if (name === 'abstract' || name === 'trans-abstract') open('Abstract');
    if (name === 'body') open('Text článku');
    if (name === 'back') open('Závěrečné údaje');
    if (selfClosing) continue;
    if (skipped.has(name)) skipping++;
    if (name === 'title' && !skipping && titled.has(stack.at(-1)) && !stack.includes('abstract') && !stack.includes('trans-abstract')) title = '';
    if ((name === 'td' || name === 'th') && !skipping) parts.at(-1).text += '  |  ';
    stack.push(name);
  }
  return parts.map(part => ({ ...part, text: part.text.replace(/[ \t]*\n\s*/g, '\n').trim() })).filter(part => part.text);
}

export async function fromEuropePmc(input, fetcher) {
  const search = query(input);
  if (!search) return null;
  try {
    const found = await fetcher(`${API}search?query=${encodeURIComponent(search)}&format=json&pageSize=1`,
      { credentials: 'omit', signal: AbortSignal.timeout(10_000) });
    const record = found.ok && (await found.json()).resultList?.result?.[0];
    if (!record?.pmcid) return null;
    const response = await fetcher(`${API}${record.pmcid}/fullTextXML`, { credentials: 'omit', signal: AbortSignal.timeout(25_000) });
    if (!response.ok) return null;
    const source = { parts: readArticleXml(await response.text()), doi: doiFrom(record.doi),
      url: `https://europepmc.org/article/PMC/${record.pmcid}`, publishedDoi: '' };
    // Záznam bez těla článku nestačí, abstrakt sám shrnutí neuživí.
    return enoughText({ parts: source.parts.filter(part => part.label !== 'Abstract' && part.label !== 'Údaje o článku') }) ? source : null;
  } catch {
    return null;
  }
}
