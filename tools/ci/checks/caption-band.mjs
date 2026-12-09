// @ts-check
// Purpose: R11 — scene content is positioned above contentMaxY; the caption band below it is reserved for captions.
// Usage: loaded by tools/ci/run.mjs. Only scene files are checked (the caption element itself lives in index.html).
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { compositionFiles, lineOf } from '../lib.mjs';

/** @param {string} text @param {number} maxY */
export function inCaptionBand(text, maxY) {
  const re = /\btop\s*:\s*['"]?\+?\(?\s*(\d{3,4})(?:px)?/g;
  return [...text.matchAll(re)].filter(m => Number(m[1]) > maxY).map(m => ({ y: Number(m[1]), line: lineOf(text, m.index ?? 0) }));
}

/** @param {string} f */
const isScene = f => f.includes('/scenes/') || /^scene[-\d]/.test(basename(f));

export default {
  /** @param {any} ctx */
  run(ctx) {
    return compositionFiles(ctx.art.composition).filter(isScene).flatMap(f =>
      inCaptionBand(readFileSync(f, 'utf8'), ctx.rule.params.contentMaxY).map(b => ({
        file: relative(ctx.root, f), line: b.line, msg: `content at y=${b.y}, inside the caption band`,
      })));
  },
};
