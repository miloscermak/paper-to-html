// Asi 400 tisíc tokenů. S přiloženým PDF se to vejde do milionu, který oba nabízené modely zvládnou.
const MAX_TEXT = 1_200_000;
export const NO_TEXT = 'Celý text studie se nepodařilo načíst. Použij PDF s textovou vrstvou nebo plný text.';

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

export const isArxiv = doi => doi.startsWith('10.48550/arxiv.');

export function doiUrl(doi) {
  return 'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/');
}

export function headerDoi(text) {
  const header = text.split(/^\s*(?:abstract|abstrakt|souhrn|introduction|úvod)\b/im)[0].slice(0, 2500);
  const match = header.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|\bdoi\s*:?\s*)(10\.\d{4,9}\/[^\s<>"]+)/i);
  return doiFrom(match?.[1]?.replace(/[.,;]+$/, ''));
}

// Vydavatelé tisknou DOI i pod abstrakt, arXiv dává na první stranu razítko.
export function pdfDoi(firstPage) {
  const certain = headerDoi(firstPage);
  if (certain) return { doi: certain };
  const arxiv = firstPage.match(/\barXiv:(\d{4}\.\d{4,5})(?:v\d+)?\s*\[[a-z-]+(?:\.[a-z-]+)?\]/i)?.[1];
  if (arxiv) return { doi: '10.48550/arxiv.' + arxiv };
  const found = [...new Set([...firstPage.matchAll(/(?:doi\.org\/|\bdoi\s*:?\s*)(10\.\d{4,9}\/[^\s<>"]+)/gi)]
    .map(match => doiFrom(match[1].replace(/[.,;)\]]+$/, ''))).filter(Boolean))];
  // DOI zlomené na konci řádku je jen začátkem toho úplného.
  const complete = found.filter(doi => !found.some(other => other !== doi && other.startsWith(doi)));
  return complete.length === 1 ? { doi: complete[0], doiGuessed: true } : { doi: '' };
}

const squash = text => text.replace(/<[^>]+>/g, '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\d]+/gu, '');
export function titleMatches(title, source) {
  const key = squash(title || '').slice(0, 60);
  return key.length >= 12 && source.parts.some(part => squash(part.text).includes(key));
}

export const textLength = source => source.parts.reduce((size, part) => size + part.text.length, 0);

export function enoughText(source) {
  return textLength(source) >= 1000;
}

export function validateSource(source) {
  if (!enoughText(source)) throw new Error(NO_TEXT);
  const size = textLength(source);
  if (size > MAX_TEXT) {
    throw new Error(`Text má ${size.toLocaleString('cs')} znaků, najednou jich jde zpracovat nejvýš ${MAX_TEXT.toLocaleString('cs')}. Zkus PDF bez příloh nebo jen jednu část.`);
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

// Citovanost a zařazení časopisu jsou jen doplněk. Když OpenAlex mlčí, shrnutí vznikne i bez nich.
async function openAlexFacts(doi, year, fetcher) {
  try {
    const work = await recordAt(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`
      + '?select=doi,citation_normalized_percentile,primary_location', fetcher);
    // OpenAlex slučuje preprint s vydanou verzí. Údaje o jiné verzi sem nepatří.
    if (!work || doiFrom(work.doi || '') !== doi) return {};
    const journal = work.primary_location?.source;
    const stats = journal?.type === 'journal' && journal.id
      ? (await recordAt(`https://api.openalex.org/sources/${journal.id.split('/').pop()}?select=summary_stats`, fetcher))?.summary_stats : null;
    const rank = work.citation_normalized_percentile;
    const settled = new Date().getFullYear() - year >= 2;
    return {
      hijacked: journal?.is_suspected_hijacked === true,
      databases: [journal?.listed_in?.includes('medline') && 'MEDLINE', journal?.is_in_doaj && 'DOAJ'].filter(Boolean),
      journalMean: stats?.['2yr_mean_citedness'],
      rank: !settled ? '' : rank?.is_in_top_1_percent ? 'Patří k jednomu procentu nejcitovanějších prací svého oboru a stáří.'
        : rank?.is_in_top_10_percent ? 'Patří k desetině nejcitovanějších prací svého oboru a stáří.' : '',
    };
  } catch {
    return {};
  }
}

async function crossrefFacts(record, doi, fetcher) {
  const year = record.published?.['date-parts']?.[0]?.[0];
  const journal = record.type === 'journal-article' ? record['container-title']?.[0] : '';
  const extra = await openAlexFacts(doi, year, fetcher);
  const facts = [];
  if (journal) {
    const databases = extra.databases?.join(' a ');
    facts.push({ title: 'Časopis', text: journal + (extra.hijacked ? '. Pozor, OpenAlex má podezření na podvodnou napodobeninu časopisu.'
      : databases ? `. Zařazení v databázi, která časopisy posuzuje: ${databases}.` : '.') });
  }
  if (Number.isFinite(extra.journalMean)) {
    facts.push({ title: 'Ohlas časopisu', text: `Průměrný počet citací na článek za dva roky: ${extra.journalMean.toLocaleString('cs', { maximumFractionDigits: 1 })}. Je to obdoba impakt faktoru a o kvalitě této konkrétní práce nevypovídá.` });
  }
  const cited = record['is-referenced-by-count'];
  if (Number.isFinite(cited)) {
    const age = year && new Date().getFullYear() - year < 2 ? 'Práce je čerstvá, z počtu citací se zatím nedá nic vyvozovat.' : extra.rank;
    facts.push({ title: 'Citace této práce', text: `${cited.toLocaleString('cs')} podle Crossrefu. ${age || ''}`.trim() });
  }
  const funders = [...new Set((record.funder || []).map(funder => funder.name).filter(Boolean))].slice(0, 5);
  if (funders.length) facts.push({ title: 'Financování podle registru', text: funders.join(', ') + '.' });
  return {
    facts, title: record.title?.[0] || '', journal: journal || '', year: year ? String(year) : '',
    authors: (record.author || []).map(author => [author.given, author.family].filter(Boolean).join(' ')).filter(Boolean),
  };
}

export async function checkPublication(source, fetcher = fetch) {
  const { doi, publishedDoi: directVersion } = source;
  const version = directVersion && directVersion !== doi ? directVersion : '';
  const result = { notices: [], publishedDoi: version, type: '', status: '', facts: [], authors: [], journal: '', year: '' };
  if (!doi) return { ...result, status: 'Kontrola registrů potřebuje DOI.' };

  try {
    const path = encodeURIComponent(doi);
    const crossref = (await recordAt('https://api.crossref.org/works/' + path, fetcher))?.message;
    if (crossref) {
      const notices = crossref['updated-by'] || [];
      const published = (crossref.relation?.['is-preprint-of'] || [])
        .find(item => item['id-type'] === 'doi' && doiFrom(item.id) && doiFrom(item.id) !== doi);
      return {
        ...await crossrefFacts(crossref, doi, fetcher),
        notices: notices.map(notice => ({ type: notice.type || notice.label || 'aktualizace', doi: doiFrom(notice.DOI) })),
        publishedDoi: version || doiFrom(published?.id),
        type: crossref.type || '',
        status: notices.length ? 'Crossref eviduje aktualizaci této práce.' : 'V záznamu Crossref není uvedena aktualizace.',
      };
    }

    const data = (await recordAt('https://api.datacite.org/dois/' + path, fetcher))?.data?.attributes;
    if (!data) return { ...result, status: 'DOI se v Crossrefu ani DataCite nepodařilo dohledat.' };
    const published = data.relatedIdentifiers?.find(item =>
      // ArXiv značí vydanou verzi vztahem IsVersionOf. Jinde tenhle vztah znamená jen další verzi záznamu.
      (item.relationType === 'IsPreprintOf' || (isArxiv(doi) && item.relationType === 'IsVersionOf'))
      && item.relatedIdentifierType === 'DOI' && doiFrom(item.relatedIdentifier) && doiFrom(item.relatedIdentifier) !== doi);
    return {
      ...result,
      publishedDoi: version || doiFrom(published?.relatedIdentifier),
      type: isArxiv(doi) ? 'Preprint' : data.types?.resourceTypeGeneral || '',
      status: 'DOI je v DataCite. Opravy a stažení u vydavatele zůstávají k ověření.',
    };
  } catch {
    return { ...result, status: 'Registr DOI právě neodpověděl. Stav publikace zůstává k ověření.' };
  }
}
