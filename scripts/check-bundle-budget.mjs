// Performance budget gate for the production build. Run after `npm run build`.
//
// Budgets are gzip transfer sizes for JavaScript/CSS chunks. The XLSX parser is lazy and only downloads when an import/export is opened.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'dist', 'assets');

const budgets = [
  { pattern: /^index-.*\.js$/, label: 'application entry', maxKb: 130 },
  { pattern: /^App-.*\.js$/, label: 'auth route entry', maxKb: 70 },
  { pattern: /^MarketingApp-.*\.js$/, label: 'marketing entry', maxKb: 30 },
  { pattern: /^ErpShell-.*\.js$/, label: 'authenticated shell entry', maxKb: 10 },
  { pattern: /^ProductionShell-.*\.js$/, label: 'production shell', maxKb: 25 },
  { pattern: /^xlsx(?:Engine)?-.*\.js$/, label: 'lazy XLSX engine', maxKb: 160 },
  { pattern: /^pdf-renderer-.*\.js$/, label: 'lazy PDF renderer', maxKb: 150 },
  { pattern: /^pdf\.worker\.min-.*\.mjs$/, label: 'lazy PDF worker', maxKb: 400 },
  { pattern: /^index-.*\.css$/, label: 'application CSS', maxKb: 42 },
  { pattern: /.*\.js$/, label: 'any other JavaScript chunk', maxKb: 60 },
];

let files;
try {
  files = readdirSync(assetsDir).filter((name) => /\.(m?js|css)$/.test(name));
} catch {
  console.error('FAIL dist/assets is missing. Run `npm run build` first.');
  process.exit(1);
}

const failures = [];
const rows = [];
// The browser silently inherits a neutral color when a semantic utility is missing.
const requiredSelectors = new Set(['.text-ql-success-ink', '.text-ql-danger-ink']);
for (const file of files.sort()) {
  const content = readFileSync(path.join(assetsDir, file));
  if (file.endsWith('.js') && content.includes('.jsxDEV(')) {
    failures.push(`${file} calls the development JSX runtime in a production bundle.`);
  }
  if (file.endsWith('.css')) {
    for (const selector of requiredSelectors) {
      if (content.includes(selector)) requiredSelectors.delete(selector);
    }
  }
  const sizeKb = gzipSync(content, { level: 9 }).length / 1024;
  const budget = budgets.find((candidate) => candidate.pattern.test(file));
  if (!budget) continue;
  const pass = sizeKb <= budget.maxKb;
  rows.push({ file, sizeKb, budget, pass });
  if (!pass) failures.push(`${file} is ${sizeKb.toFixed(2)} KB gzip; budget is ${budget.maxKb} KB (${budget.label}).`);
}

for (const selector of requiredSelectors) failures.push(`Missing production CSS selector ${selector}.`);

for (const row of rows.sort((a, b) => b.sizeKb - a.sizeKb)) {
  const marker = row.pass ? 'PASS' : 'FAIL';
  console.log(
    `${marker} ${row.file.padEnd(44)} ${row.sizeKb.toFixed(2).padStart(8)} KB gzip  / ${String(row.budget.maxKb).padStart(4)} KB  ${row.budget.label}`,
  );
}

if (failures.length > 0) {
  console.error('');
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}
console.log(`\nBundle budgets met for ${rows.length} chunk(s).`);
