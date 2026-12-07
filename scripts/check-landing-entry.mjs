// Fails the production build when the public landing page's
// first-load module graph still contains the full app or the
// Firestore / Functions / Storage SDKs.
//
// Walks only static imports from dist/index.html. Dynamic
// import() edges (the full App, Functions-on-demand) are allowed
// and are not part of first paint.

import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

const INITIAL_GZIP_BUDGET = 180 * 1024;
const FORBIDDEN_CHUNK = /firebase-(?:firestore|functions|storage|vendor)/;
const FORBIDDEN_SOURCE = 'helper-dashboard';

function staticDeps(code) {
  const deps = [];
  const re = /(?:from|import)\s*['"](\.[^'"]+\.js)['"]/g;
  let match = re.exec(code);
  while (match) {
    const index = match.index;
    const before = code.slice(Math.max(0, index - 12), index);
    if (!/import\s*\(\s*$/.test(before)) deps.push(match[1]);
    match = re.exec(code);
  }
  return deps;
}

const queue = [];
for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)) {
  queue.push(join(dist, match[1].replace(/^\//, '')));
}

const seen = new Set();
const files = [];
while (queue.length) {
  const abs = queue.shift();
  if (seen.has(abs)) continue;
  seen.add(abs);
  const url = abs.slice(dist.length);
  const code = readFileSync(abs, 'utf8');
  files.push({ url, abs, code, bytes: statSync(abs).size, gzip: gzipSync(code).length });
  for (const dep of staticDeps(code)) {
    queue.push(resolve(dirname(abs), dep));
  }
}

const problems = [];
let raw = 0;
let gzip = 0;
for (const file of files) {
  raw += file.bytes;
  gzip += file.gzip;
  const base = file.url.split('/').pop();
  if (FORBIDDEN_CHUNK.test(base)) {
    problems.push(`${file.url} is in the landing first-load graph`);
  }
  if (file.code.includes(FORBIDDEN_SOURCE)) {
    problems.push(`${file.url} contains ${FORBIDDEN_SOURCE}`);
  }
}

console.log('Landing first-load JS:');
for (const file of files) {
  console.log(
    `  ${file.url}  ${file.bytes} B raw  ${file.gzip} B gzip`,
  );
}
console.log(`  total ${raw} B raw  ${gzip} B gzip  (budget ${INITIAL_GZIP_BUDGET} B gzip)`);

if (gzip > INITIAL_GZIP_BUDGET) {
  problems.push(`landing first-load JS gzip ${gzip} exceeds ${INITIAL_GZIP_BUDGET}`);
}
if (files.length === 0) {
  problems.push('no JS entry found in dist/index.html');
}

if (problems.length) {
  console.error(problems.map((line) => `landing entry check: ${line}`).join('\n'));
  process.exit(1);
}
