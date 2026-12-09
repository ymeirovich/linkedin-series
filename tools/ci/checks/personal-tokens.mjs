// @ts-check
// Purpose: R12 — compositions use --yz-* personal tokens only; SysAid (--sa-*), Brand 2026 (--b26-*) and Academy tokens are findings.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles, lineOf } from '../lib.mjs';

/** @param {string} text */
export function employerTokens(text) {
  return [...text.matchAll(/--(?:sa|b26|academy)-[\w-]+/g)].map(m => ({ token: m[0], line: lineOf(text, m.index ?? 0) }));
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    return compositionFiles(ctx.art.composition).flatMap(f =>
      employerTokens(readFileSync(f, 'utf8')).map(t => ({ file: relative(ctx.root, f), line: t.line, msg: `employer token ${t.token}` })));
  },
};
