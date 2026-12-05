/**
 * Local security invariants for the browser-only Watermark build.
 *
 * This is not a substitute for dependency auditing. It catches source-level
 * regressions that would weaken the local-first model: HTML sinks, dynamic
 * code execution, unexpected network primitives, lifecycle scripts and remote
 * top-level resources.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const failures = [];

function filesUnder(entry) {
  const full = path.join(root, entry);
  if (!fs.existsSync(full)) return [];
  const stat = fs.statSync(full);
  if (stat.isFile()) return [full];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((item) => {
    const child = path.join(full, item.name);
    if (item.isDirectory()) return filesUnder(path.relative(root, child));
    return child.endsWith('.ts') || child.endsWith('.tsx') ? [child] : [];
  });
}

const files = filesUnder('src');

const forbidden = [
  [/dangerouslySetInnerHTML/, 'React raw HTML injection'],
  [/\.innerHTML\s*=/, 'innerHTML assignment'],
  [/\.outerHTML\s*=/, 'outerHTML assignment'],
  [/document\.write\s*\(/, 'document.write'],
  [/\beval\s*\(/, 'dynamic eval'],
  [/\bnew\s+Function\s*\(/, 'dynamic Function construction'],
  [/XMLHttpRequest/, 'renderer XMLHttpRequest'],
  [/WebSocket\s*\(/, 'renderer WebSocket'],
  [/child_process/, 'Node process spawning'],
  [/require\(\s*['"]http/, 'Node HTTP module'],
];

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const relative = path.relative(root, file);
  for (const [pattern, reason] of forbidden) {
    if (pattern.test(text)) failures.push(`${relative}: ${reason}`);
  }
  text.split('\n').forEach((line, index) => {
    if (!line.includes('fetch(')) return;
    if (line.includes('sample-asset.png') && line.includes('BASE_URL')) return;
    failures.push(`${relative}:${index + 1}: unexpected fetch() primitive`);
  });
}

for (const lockfile of ['package-lock.json']) {
  if (!fs.existsSync(path.join(root, lockfile))) failures.push(`Required lockfile missing: ${lockfile}`);
}

const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const lifecycle of ['preinstall', 'install', 'postinstall']) {
  if (packageJson.scripts?.[lifecycle]) failures.push(`Lifecycle script is forbidden: ${lifecycle}`);
}

const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (/<script[^>]+src=["']https?:/i.test(indexHtml)) failures.push('Remote script in index.html');
if (/<link[^>]+href=["']https?:/i.test(indexHtml)) failures.push('Remote stylesheet/resource in index.html');

if (failures.length > 0) {
  console.error('Watermark security check FAILED:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Watermark security check passed (${files.length} source files scanned).`);
