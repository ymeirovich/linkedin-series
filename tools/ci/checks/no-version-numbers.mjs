// @ts-check
// Purpose: R08 — no version numbers in what readers see (v1.2, "version 3"). File names in backticks are ignored.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] with file and line.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { lineOf, stripNonClaims } from '../lib.mjs';

/** @param {string} text */
export function findVersions(text) {
  const clean = stripNonClaims(text);
  return [...clean.matchAll(/\bv\d+(?:[._]\d+)+\b|\bversion\s+\d+(?:\.\d+)*\b/gi)].map(m => m[0]);
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      const md = readFileSync(ctx.art[k], 'utf8');
      for (const v of findVersions(md)) {
        out.push({ file: relative(ctx.root, ctx.art[k]), line: lineOf(md, Math.max(0, md.indexOf(v))), msg: `version number "${v}"` });
      }
    }
    return out;
  },
};
