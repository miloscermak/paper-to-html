import { fileName, summarizeSource } from './zpracovani.mjs';
import { doiFrom } from './publikace.mjs';
import { loadWebSource } from './zdroj-web.js';

const form = document.getElementById('study-form');
const file = document.getElementById('paper-file');
const link = document.getElementById('paper-link');
const text = document.getElementById('paper-text');
const key = document.getElementById('api-key');
const submit = document.getElementById('submit-study');
const status = document.getElementById('status');
const result = document.getElementById('result');
const download = document.getElementById('download');
const frame = document.getElementById('preview');
let downloadUrl;

function updateSource() {
  const selected = form.elements.source.value;
  for (const group of form.querySelectorAll('[data-source]')) {
    const active = group.dataset.source === selected;
    const input = group.querySelector('input, textarea');
    group.hidden = !active;
    input.disabled = !active;
    input.required = active;
  }
}

function report(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

async function loadAssets() {
  const [methodology, css, script] = await Promise.all(['metodika.md', 'vzhled.css', 'interakce.js'].map(async fileName => {
    const response = await fetch(new URL(fileName, import.meta.url));
    if (!response.ok) throw new Error('Šablonu shrnutí se nepodařilo načíst. Obnov stránku.');
    return response.text();
  }));
  return { methodology, css, script };
}

form.addEventListener('change', event => {
  if (event.target.name === 'source') updateSource();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  const selected = form.elements.source.value;
  const source = selected === 'file' ? file.files[0] : selected === 'link' ? link.value.trim() : { text: text.value.trim() };
  const enteredDoi = document.getElementById('paper-doi').value.trim();
  const doi = doiFrom(enteredDoi);
  if (enteredDoi && !doi) {
    document.querySelector('.settings').open = true;
    document.getElementById('paper-doi').focus();
    report('Zkontroluj DOI. Má začínat číslem 10.', true);
    return;
  }
  const apiKey = key.value.trim();
  if (!apiKey) {
    key.focus();
    report('Vlož svůj klíč k OpenRouteru.', true);
    return;
  }

  const modelSelect = document.getElementById('model');
  const model = modelSelect.value;
  const modelName = modelSelect.selectedOptions[0].textContent;
  submit.disabled = true;
  report('Připravuji zpracování…');
  try {
    const assets = await loadAssets();
    const { html, study, usage } = await summarizeSource(source, {
      doi, apiKey, model, assets, loadSource: loadWebSource, log: report,
    });
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    download.href = downloadUrl;
    download.download = fileName(study.originalTitle || study.headline) + '.html';
    frame.srcdoc = html;
    const price = Number.isFinite(usage?.cost) ? `Cena dle OpenRouteru ${usage.cost.toFixed(4)} USD.` : '';
    const omitted = study.omitted ? `Vynechané nedoložené položky nebo citace: ${study.omitted}.` : '';
    const titleNotice = study.originalTitle ? '' : 'Název studie ověř před sdílením podle originálu.';
    const missing = study.missingSections.length ? `Chybí doklady pro části ${study.missingSections.join(', ')}.` : '';
    document.getElementById('result-meta').textContent = [missing, titleNotice, `Model ${modelName}.`, price, omitted].filter(Boolean).join(' ');
    const heading = document.getElementById('result-title');
    heading.textContent = missing ? 'Částečné shrnutí je hotové' : 'Shrnutí je hotové';
    result.hidden = false;
    report('HTML je připravené ke stažení.');
    heading.focus();
  } catch (error) {
    const message = error.name === 'TimeoutError' ? 'Zpracování trvalo příliš dlouho. Zkus to znovu.' : error.message;
    report(message, true);
  } finally {
    submit.disabled = false;
  }
});
addEventListener('pagehide', () => { key.value = ''; });
updateSource();
submit.disabled = false;
