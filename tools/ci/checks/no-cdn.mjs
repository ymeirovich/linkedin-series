// @ts-check
// Purpose: R13 — scripts, stylesheets and imports load from the composition folder, never from the network.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles, lineOf } from '../lib.mjs';

/** @param {string} text */
export function remoteLoads(text) {
  const re = /<script[^>]+src=["']https?:[^"']+|<link[^>]+href=["']https?:[^"']+|@import\s+(?:url\()?["']?https?:[^"')\s]+|\bimport\s[^;]*?from\s+["']https?:[^"']+/g;
  return [...text.matchAll(re)].map(m => ({ what: m[0].slice(0, 90), line: lineOf(text, m.index ?? 0) }));
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    return compositionFiles(ctx.art.composition).flatMap(f =>
      remoteLoads(readFileSync(f, 'utf8')).map(r => ({ file: relative(ctx.root, f), line: r.line, msg: `loads from the network: ${r.what}` })));
  },
};
