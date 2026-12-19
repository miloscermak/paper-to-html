import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const output = new URL('_site/', root);
await rm(output, { recursive: true, force: true });
await mkdir(output);
await cp(new URL('web/', root), output, { recursive: true });

const assets = ['vzhled.css', 'interakce.js', 'obsah.mjs', 'zadani.mjs',
  'europepmc.mjs', 'publikace.mjs', 'stranka.mjs', 'zpracovani.mjs'];
const pdf = new URL('node_modules/pdfjs-dist/', root);
const pdfOutput = new URL('pdfjs/', output);
await mkdir(pdfOutput);
const pdfAssets = [
  // Sestava legacy funguje i ve starších prohlížečích, které neznají nejnovější metody JavaScriptu.
  ['legacy/build/pdf.min.mjs', 'pdf.mjs'], ['legacy/build/pdf.worker.min.mjs', 'pdf.worker.mjs'], ['LICENSE', 'LICENSE'],
  ['cmaps', 'cmaps'], ['standard_fonts', 'standard_fonts'],
];
await Promise.all([
  ...assets.map(file => cp(new URL(file, root), new URL(file, output))),
  ...pdfAssets.map(([from, to]) => cp(new URL(from, pdf), new URL(to, pdfOutput), { recursive: true })),
]);

// I náhled stažitelného HTML smí spustit jen přibalený skript.
const script = await readFile(new URL('interakce.js', root), 'utf8');
const hash = createHash('sha256').update(script).digest('base64');
const policy = [
  "default-src 'none'", `script-src 'self' 'sha256-${hash}'`, "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'", "connect-src 'self' https:", "frame-src 'self' blob:",
  "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
await writeFile(new URL('_headers', output), `/*
  Content-Security-Policy: ${policy}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
`);
console.log('Statický web je připravený ve složce _site.');
