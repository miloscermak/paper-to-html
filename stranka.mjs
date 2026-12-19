import { doiUrl, publicUrl } from './publikace.mjs';

function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}
const prose = text => escape(String(text ?? '').replaceAll('—', '–').replace(/(^|[\s(])-(?=\d)/g, '$1−'));
const paragraph = text => `<p>${prose(text)}</p>`;
const external = url => `href="${escape(url)}" target="_blank" rel="noopener noreferrer"`;
const noticeNames = {
  correction: 'oprava', corrigendum: 'oprava', erratum: 'oprava', addendum: 'dodatek', clarification: 'upřesnění',
  expression_of_concern: 'redakce časopisu vyjádřila pochybnosti', new_version: 'nová verze', new_edition: 'nové vydání',
  published_version: 'vydaná verze',
};
const formatNumber = new Intl.NumberFormat('cs', { maximumSignificantDigits: 16 });

function citations(items) {
  if (!items?.length) return '';
  const label = items.length === 1 ? 'Citace' : 'Citace ze studie';
  return `<details class="citations"><summary>[${label}]</summary>${items.map(item =>
    `<div><blockquote>${escape(item.excerpt).replaceAll('—', '&#8212;')}</blockquote>
      <cite>${prose(item.location)}</cite>${item.translation ? `<p class="translation">${prose(item.translation)}</p>` : ''}</div>`
  ).join('')}</details>`;
}

function card(item) {
  return paragraph(item.text) + citations(item.citations);
}

function details(item, group = '') {
  const weight = item.weight ? ` <span class="weight">(${prose(item.weight)} váha)</span>` : '';
  const name = group ? ` name="${group}"` : '';
  return `<details${name}><summary>${prose(item.title)}${weight}</summary>${card(item)}</details>`;
}

function tabs(id, label, items, content) {
  return `<div data-tabs="${label}">${items.map((item, index) =>
    `<article id="${id}-${index + 1}"><h3>${prose(item.title)}</h3>${content(item)}</article>`
  ).join('')}</div>`;
}

function graph(chart) {
  const maximum = Math.max(...chart.points.map(point => point.value));
  const canDraw = maximum > 0 && chart.points.every(point => point.value >= 0);
  const chartRows = canDraw ? `<div class="chart" aria-hidden="true">${chart.points.map(point => `
    <div class="chart-row"><span>${prose(point.label)}</span><span class="track"><span style="width:${point.value / maximum * 100}%"></span></span>
      <span class="number">${prose(formatNumber.format(point.value))}</span></div>`).join('')}</div>` : '';
  const rows = chart.points.map(point => `<tr><th scope="row">${prose(point.label)}</th>
    <td class="number">${prose(formatNumber.format(point.value))}</td><td>${citations(point.citations)}</td></tr>`).join('');
  const table = `<table><caption class="meta">${prose(chart.title)}</caption>
    <thead><tr><th scope="col">Skupina</th><th scope="col">${prose(chart.unit || 'Hodnota')}</th><th scope="col">Zdroj</th></tr></thead><tbody>${rows}</tbody></table>`;
  return `<figure><figcaption class="meta">${prose([chart.unit, chart.note].filter(Boolean).join(' · '))}</figcaption>${chartRows}
    <details${canDraw ? '' : ' open'}><summary>Hodnoty a zdroje</summary>${table}</details></figure>`;
}

function kpis(numbers) {
  if (!numbers.length) return '';
  return `<div class="kpis">${numbers.map(item => `<div><p class="kpi-value">${prose(item.value)}</p>
    <p class="kpi-label">${prose(item.label)}</p>${citations(item.citations)}</div>`).join('')}</div>`;
}

const marks = { 'silná stránka': 'plus', slabina: 'minus' };
function trust(study, publication) {
  const aspects = study.appraisal.map(item => `<li><h3>${prose(item.aspect)}
    <span class="verdict ${marks[item.verdict] || ''}">${prose(item.verdict)}</span></h3>${card(item)}</li>`).join('');
  const facts = publication.facts?.length ? `<h3>Co říkají registry</h3><dl>${publication.facts.map(fact =>
    `<div><dt>${prose(fact.title)}</dt><dd>${prose(fact.text)}</dd></div>`).join('')}</dl>` : '';
  return (study.bottomLine ? `<p class="bottom-line">${prose(study.bottomLine)}</p>` : '')
    + (aspects ? `<ul class="appraisal">${aspects}</ul><p class="meta">Posouzení připravila AI podle textu studie. Odbornou recenzi nenahrazuje.</p>` : '') + facts;
}

function publicationKind(publication, study) {
  if (/^(?:posted-content|preprint)$/i.test(publication.type) || (!publication.type && study.isPreprint)) return 'Preprint, zatím bez doložené recenze';
  return { 'journal-article': 'Článek v odborném časopise', 'proceedings-article': 'Konferenční příspěvek',
    'book-chapter': 'Kapitola v knize', dissertation: 'Disertační práce' }[publication.type] || 'Stav publikace neověřen';
}

export function renderPage(study, source, publication, { css, script, model }) {
  const url = publicUrl(source.doi ? doiUrl(source.doi) : source.url);
  const title = prose(study.originalTitle);
  const sourceTitle = url ? `<a ${external(url)}>${title || 'Odkaz na studii'}</a>` : title;
  const names = study.authors.length ? study.authors : publication.authors || [];
  const authors = names.length > 12 ? `${names.slice(0, 10).join(', ')} a další` : names.join(', ');
  const journal = publication.journal || study.publication;
  const date = study.date || publication.year;
  const metadata = [authors, journal, date].filter(Boolean).join(' · ');
  const bibliography = [prose(authors), sourceTitle, prose([journal, date].filter(Boolean).join(', ')),
    source.doi ? 'DOI ' + prose(source.doi) : ''].filter(Boolean).join('. ');
  const noticeLinks = publication.notices.map(notice => {
    const label = prose(noticeNames[notice.type.toLowerCase().replace(/[\s-]/g, '_')] || notice.type);
    return notice.doi ? `<a ${external(doiUrl(notice.doi))}>${label}</a>` : label;
  });
  const status = [prose(publication.status), noticeLinks.join(', '),
    publication.usedPublished ? 'Zpracována vydaná verze, kterou registr propojuje s preprintem.' : ''].filter(Boolean).join(' ');
  const kind = publicationKind(publication, study);
  const concern = publication.notices.some(notice => /concern/i.test(notice.type));
  const sections = [];
  const section = (id, title, content) => { if (content) sections.push({ id, title, content }); };

  section('duvera', 'Jak moc tomu věřit', trust(study, publication));
  const context = study.background.length ? `<div class="split">${study.background.map(item =>
    `<article><h3>${prose(item.title)}</h3>${card(item)}</article>`).join('')}</div>` : '';
  section('kontext', 'Jádro a kontext', context + study.terms.map(item => details(item, 'pojmy')).join(''));
  const underHood = study.methodDetail.length
    ? `<details><summary>Pod kapotou</summary>${study.methodDetail.map(item =>
      `<div><h3>${prose(item.title)}</h3>${card(item)}</div>`).join('')}</details>` : '';
  const methods = study.method.length ? tabs('krok', 'Kroky studie', study.method, card) : '';
  section('metodika', 'Jak studie vznikla', methods + underHood);
  if (study.charts.length) section('data', 'Data', tabs('graf', 'Grafy', study.charts, graph));
  if (study.findings.length) section('zjisteni', 'Klíčová zjištění', tabs('zjisteni', 'Zjištění', study.findings, card));
  const limits = [
    { title: 'Přiznávají autoři', items: study.authorLimits },
    { title: 'Kontext zvenku', items: study.outsideLimits },
  ].filter(group => group.items.length);
  if (limits.length) {
    section('limity', 'Skeptický filtr', tabs('limit', 'Limity', limits,
      group => group.items.map(item => details(item, 'limit')).join('')));
  }
  if (study.editorial) section('glosa', 'Redakční glosa', paragraph(study.editorial));
  const impact = study.impacts.length ? tabs('dopad', 'Perspektivy', study.impacts, card) : '';
  section('dopady', 'Dopady a otázky', impact + study.questions.map(item => details(item, 'otazky')).join(''));

  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${prose(study.headline)}</title>
<style>${css}</style>
</head>
<body id="zacatek">
<div class="topbar"><div class="wrap"><a class="brand" href="#zacatek">Vědci zjistili</a><nav aria-label="Obsah">
${sections.map(({ id, title }) => `<a href="#${id}">${title}</a>`).join(' ')}
</nav></div><progress value="0" max="1" aria-label="Postup čtení"></progress></div>
<main class="wrap">
<header>
<h1>${prose(study.headline)}</h1>
${study.missingSections.length ? `<p class="status"><strong>Částečné shrnutí.</strong> Chybí doklady pro části ${prose(study.missingSections.join(', '))}.</p>` : ''}
${study.lead ? `<p class="lead">${prose(study.lead.text)}</p>${citations(study.lead.citations)}` : ''}
<div class="source">
<p class="meta">${prose(kind)}</p>
${sourceTitle ? `<p>${sourceTitle}</p>` : ''}
${study.originalTitle ? '' : '<p class="meta">Název studie se nepodařilo ověřit.</p>'}
${metadata ? `<p class="meta">${prose(metadata)}</p>` : ''}
${study.institutions.length ? `<p class="meta">${prose(study.institutions.join(' · '))}</p>` : ''}
</div>
${status ? `<p class="status${concern ? ' warning' : ''}">${status}</p>` : ''}
${kpis(study.keyNumbers)}
</header>
${sections.map(({ id, title, content }) =>
    `<section class="${id === 'glosa' ? 'editorial' : 'section'}" id="${id}"><h2>${title}</h2>${content}</section>`
  ).join('\n')}
<footer class="meta">
${bibliography ? `<p>${bibliography}</p>` : ''}
<p>Souhrn připravila AI${model ? ` (${prose(model)})` : ''}. Citace v rozbalovacích blocích vedou k příslušným místům v textu.</p>
</footer>
</main>
<script>${script}</script>
</body>
</html>`;
}
