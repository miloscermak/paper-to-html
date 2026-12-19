import { DEFAULT_MODEL, requestStudy, verifyStudy } from './obsah.mjs';
import { checkPublication, doiUrl } from './publikace.mjs';
import { renderPage } from './stranka.mjs';

export function fileName(title) {
  return title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 90).replace(/-+$/, '') || 'studie';
}

export async function summarizeSource(input, {
  doi, model = DEFAULT_MODEL, apiKey, loadSource, assets, fetcher = fetch, log = () => {},
}) {
  log('Načítám plný text studie…');
  let source = await loadSource(input, fetcher);
  if (doi && source.doi && source.doi !== doi) {
    throw new Error(`DOI v souboru (${source.doi}) se liší od zadaného DOI (${doi}).`);
  }
  source.doi = doi || source.doi;
  log('Ověřuji publikační záznam…');
  let publication = await checkPublication(source, fetcher);

  function assertNotRetracted() {
    const retraction = publication.notices.find(notice => /retract|withdraw|removal/i.test(notice.type));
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
  const { study, usage } = await requestStudy({ source, publication, methodology: assets.methodology, model, apiKey, fetcher });
  const verified = verifyStudy(study, source);
  return { html: renderPage(verified, source, publication, { ...assets, model }), study: verified, usage };
}
