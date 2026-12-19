const MAX_TEXT = 350_000;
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

export function enoughText(source) {
  return source.parts.reduce((size, part) => size + part.text.length, 0) >= 1000;
}

export function validateSource(source) {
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
    // ArXiv značí vydanou verzi vztahem IsVersionOf. Jinde tenhle vztah znamená jen další verzi záznamu.
    const journal = isArxiv(doi) && !version && data.relatedIdentifiers?.find(item =>
      item.relationType === 'IsVersionOf' && item.relatedIdentifierType === 'DOI' && doiFrom(item.relatedIdentifier));
    return {
      ...result,
      notices: journal ? [{ type: 'published_version', doi: doiFrom(journal.relatedIdentifier) }] : [],
      publishedDoi: version || doiFrom(published?.relatedIdentifier),
      type: isArxiv(doi) ? 'Preprint' : data.types?.resourceTypeGeneral || '',
      status: journal ? 'Shrnutí vychází z preprintu. ArXiv k němu uvádí vydanou verzi, která se může lišit.'
        : 'DOI je v DataCite. Opravy a stažení u vydavatele zůstávají k ověření.',
    };
  } catch {
    return { ...result, status: 'Registr DOI právě neodpověděl. Stav publikace zůstává k ověření.' };
  }
}
