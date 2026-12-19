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
const cancel = document.getElementById('cancel');
const elapsed = document.getElementById('elapsed');
const frame = document.getElementById('preview');
let downloadUrl;
let controller;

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

// Model odpovídá i několik minut. Běžící čas ukáže, že stránka nezamrzla.
function startClock() {
  const start = Date.now();
  const tick = () => {
    const seconds = Math.floor((Date.now() - start) / 1000);
    elapsed.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  tick();
  cancel.hidden = elapsed.hidden = false;
  const timer = setInterval(tick, 1000);
  return () => {
    clearInterval(timer);
    cancel.hidden = elapsed.hidden = true;
  };
}

async function loadAssets() {
  const [css, script] = await Promise.all(['vzhled.css', 'interakce.js'].map(async fileName => {
    const response = await fetch(new URL(fileName, import.meta.url));
    if (!response.ok) throw new Error('Šablonu shrnutí se nepodařilo načíst. Obnov stránku.');
    return response.text();
  }));
  return { css, script };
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
  controller = new AbortController();
  const { signal } = controller;
  const fetcher = (url, options = {}) => fetch(url, { ...options,
    signal: options.signal && AbortSignal.any ? AbortSignal.any([options.signal, signal]) : signal });
  const stopClock = startClock();
  report('Připravuji zpracování…');
  try {
    const assets = await loadAssets();
    const { html, study, usage } = await summarizeSource(source, {
      doi, apiKey, model, assets, loadSource: loadWebSource, log: report, fetcher,
      confirmLong: message => confirm(message + '\n\nPokračovat?'),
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
    if (signal.aborted) report('Zpracování je zrušené. Požadavek, který už model dostal, může OpenRouter naúčtovat.');
    else report(error.message, true);
  } finally {
    stopClock();
    submit.disabled = false;
  }
});
cancel.addEventListener('click', () => controller?.abort());
addEventListener('pagehide', () => { key.value = ''; });
updateSource();
submit.disabled = false;
