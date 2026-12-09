// @ts-check
// Purpose: keep everything on the redaction list out of the public repo. Scans every tracked file (or, with --staged,
//          the files staged for commit) for the patterns; the list itself lives outside the public repo.
// Usage: node tools/ci/leak-check.mjs [--staged]   patterns from env REDACTION_PATTERNS_JSON or private/redaction.json
// Output: one line per hit (file:line, label, never the matched text); exit 1 on any hit or when no patterns load.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRedactionPatterns } from './lib.mjs';
import { findHits } from './checks/redaction.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_BYTES = 2 * 1024 * 1024;

/** @param {Buffer} buf */
const looksBinary = buf => buf.subarray(0, 8000).includes(0);

/**
 * @param {string[]} files paths relative to root
 * @param {{label: string, regex: string, flags: string}[]} patterns
 * @param {(f: string) => Buffer} read
 */
export function scanFiles(files, patterns, read) {
  /** @type {{file: string, line: number, label: string}[]} */
  const hits = [];
  for (const f of files) {
    const buf = read(f);
    if (buf.length > MAX_BYTES || looksBinary(buf)) continue;
    for (const h of findHits(buf.toString('utf8'), patterns)) hits.push({ file: f, line: h.line, label: h.label });
  }
  return hits;
}

function main() {
  const patterns = loadRedactionPatterns(ROOT);
  if (!patterns) {
    console.log('leak-check: no patterns (set REDACTION_PATTERNS_JSON, or add private/redaction.json): refusing to pass');
    process.exit(1);
  }
  const staged = process.argv.includes('--staged');
  const args = staged ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'] : ['ls-files', '-z'];
  const files = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
    .filter(f => existsSync(join(ROOT, f)) && statSync(join(ROOT, f)).isFile());
  const hits = scanFiles(files, patterns, f => readFileSync(join(ROOT, f)));
  for (const h of hits.slice(0, 20)) console.log(`leak-check: ${h.file}:${h.line} — ${h.label}`);
  if (hits.length > 20) console.log(`leak-check: … ${hits.length - 20} more`);
  console.log(`leak-check: ${files.length} files, ${patterns.length} patterns, ${hits.length} hits`);
  process.exit(hits.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
