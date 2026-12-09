// @ts-check
// Purpose: R09 — no font size below the floor in rules.yaml, in any composition source file.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles, lineOf } from '../lib.mjs';

/** @param {string} text @param {number} min */
export function smallFonts(text, min) {
  const re = /(?:font-size|fontSize)\s*:\s*['"]?(\d+(?:\.\d+)?)px/g;
  return [...text.matchAll(re)].filter(m => Number(m[1]) < min).map(m => ({ px: Number(m[1]), line: lineOf(text, m.index ?? 0) }));
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    return compositionFiles(ctx.art.composition).flatMap(f =>
      smallFonts(readFileSync(f, 'utf8'), ctx.rule.params.min).map(s => ({
        file: relative(ctx.root, f), line: s.line, msg: `${s.px}px is under the ${ctx.rule.params.min}px floor`,
      })));
  },
};
