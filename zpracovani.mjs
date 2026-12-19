import { DEFAULT_MODEL, requestStudy, verifyStudy } from './obsah.mjs';
import { checkPublication, doiUrl, textLength, titleMatches } from './publikace.mjs';
import { renderPage } from './stranka.mjs';

export function fileName(title) {
  return title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 90).replace(/-+$/, '') || 'studie';
}

// Nad touhle délkou už vstup stojí znatelné peníze, uživatel ho proto nejdřív potvrdí.
const LONG_TEXT = 350_000;

export async function summarizeSource(input, {
  doi, model = DEFAULT_MODEL, apiKey, loadSource, assets, fetcher = fetch, log = () => {},
  confirmLong = () => true,
}) {
  log('Načítám plný text studie…');
  let source = await loadSource(input, fetcher);
  if (doi && source.doi && source.doi !== doi) {
    throw new Error(`DOI v souboru (${source.doi}) se liší od zadaného DOI (${doi}).`);
  }
  source.doi = doi || source.doi;
  log('Ověřuji publikační záznam…');
  let publication = await checkPublication(source, fetcher);
  if (!doi && source.doiGuessed && !titleMatches(publication.title, source)) {
    // DOI mimo hlavičku může patřit citované práci. Bez shody názvu ho nepoužijeme.
    source.doi = '';
    publication = await checkPublication(source, fetcher);
  }

  function assertNotRetracted({ notices }) {
    const retraction = notices.find(notice => /retract|withdraw|removal/i.test(notice.type));
    if (retraction) {
      throw new Error('Registr eviduje stažení studie.' + (retraction.doi ? ' Oznámení ' + doiUrl(retraction.doi) : ''));
    }
  }

  assertNotRetracted(publication);
  if (publication.publishedDoi) {
    const publishedUrl = doiUrl(publication.publishedDoi);
    log(`Registr uvádí vydanou verzi ${publishedUrl}. Načítám její text…`);
    const published = await checkPublication({ doi: publication.publishedDoi }, fetcher);
    assertNotRetracted(published);
    try {
      const version = await loadSource(publishedUrl, fetcher);
      // Stránka za paywallem mívá jen abstrakt. Výrazně kratší text preprint nenahradí.
      if (textLength(version) < textLength(source) / 2) throw new Error('Vydaná verze není celá.');
      source = { ...version, doi: publication.publishedDoi };
      publication = { ...published, usedPublished: true };
    } catch {
      // Text vydané verze bývá za paywallem. Lepší je preprint s přiznáním než nic.
      publication = { ...publication, type: 'Preprint',
        status: 'Shrnutí vychází z preprintu. Vydanou verzi se nepodařilo načíst a může se lišit.',
        notices: [...publication.notices, { type: 'published_version', doi: publication.publishedDoi }] };
    }
  }

  const size = textLength(source);
  if (size > LONG_TEXT && !confirmLong(`Studie je dlouhá, má ${size.toLocaleString('cs')} znaků. `
    + 'Zpracování může stát od desítek centů po několik dolarů.')) {
    throw new Error('Zpracování je zrušené. Modelu se nic neposlalo a nic nestálo.');
  }

  log(`Studii čte ${model}. Může to trvat několik minut…`);
  const { study, usage } = await requestStudy({ source, publication, model, apiKey, fetcher });
  const verified = verifyStudy(study, source);
  return { html: renderPage(verified, source, publication, { ...assets, model }), study: verified, usage };
}
