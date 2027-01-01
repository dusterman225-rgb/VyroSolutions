import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(projectDir, '../../..');
const outDir = path.join(projectDir, 'www');
const paySource = path.join(repoRoot, 'pay');

function copy(source, destination) {
  if (!fs.existsSync(source)) throw new Error(`Required source not found: ${source}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true });
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Keep the original /pay path layout so its relative CSS, JS, image and page links work.
for (const entry of fs.readdirSync(paySource, { withFileTypes: true })) {
  copy(path.join(paySource, entry.name), path.join(outDir, entry.name));
}

// The payment app links to these root-level legal/privacy pages.
for (const file of ['legal.html', 'privacy.html', 'terms.html', 'crypto-risk.html', 'esign.html', 'community-terms.html', 'card-terms.html']) {
  const source = path.join(repoRoot, file);
  if (fs.existsSync(source)) copy(source, path.join(outDir, file));
}

console.log(`Prepared VyqilPay web assets at ${outDir}`);
