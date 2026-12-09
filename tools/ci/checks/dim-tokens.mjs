// @ts-check
// Purpose: R10 — --yz-signal-dim, --yz-break-dim and --yz-rule are never used as text colour (they fail 4.5:1 on ink).
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles, lineOf } from '../lib.mjs';

/** @param {string} text */
export function dimAsText(text) {
  const re = /(?<![\w-])color\s*:\s*['"]?var\(--yz-(signal-dim|break-dim|rule)\)/g;
  return [...text.matchAll(re)].map(m => ({ token: m[1], line: lineOf(text, m.index ?? 0) }));
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    return compositionFiles(ctx.art.composition).flatMap(f =>
      dimAsText(readFileSync(f, 'utf8')).map(d => ({
        file: relative(ctx.root, f), line: d.line, msg: `--yz-${d.token} used as text colour`,
      })));
  },
};
