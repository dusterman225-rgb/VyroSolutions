import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(projectDir, '../../..');
const outDir = path.join(projectDir, 'www');

function copy(source, destination) {
  if (!fs.existsSync(source)) throw new Error(`Required source not found: ${source}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true });
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// The dashboard is the app's start screen. Keep its source filename available too.
copy(path.join(repoRoot, 'business.html'), path.join(outDir, 'index.html'));
copy(path.join(repoRoot, 'business.html'), path.join(outDir, 'business.html'));
copy(path.join(repoRoot, 'dashboard.html'), path.join(outDir, 'dashboard.html'));

// Preserve the root-relative paths used by the business dashboard and its linked pages.
for (const file of ['index.html', 'account.html', 'manifest.webmanifest', 'privacy.html', 'terms.html', 'legal.html', 'crypto-risk.html', 'esign.html', 'community-terms.html', 'card-terms.html', 'login.html', 'businesses.html', 'vyqilpay.html']) {
  const source = path.join(repoRoot, file);
  if (fs.existsSync(source)) copy(source, path.join(outDir, file));
}
for (const dir of ['css', 'js', 'shared', 'icons', 'images']) {
  const source = path.join(repoRoot, dir);
  if (fs.existsSync(source)) copy(source, path.join(outDir, dir));
}

console.log(`Prepared VyqilBusiness web assets at ${outDir}`);
