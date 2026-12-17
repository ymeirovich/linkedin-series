// @ts-check
// Purpose: R28 — the post's first line fits before "…see more" and carries a number.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { extractTeaserCopy } from '../lib.mjs';

/** @param {string} copy @param {number} max @returns {string[]} */
export function line1Problems(copy, max) {
  const first = copy.split('\n').find(l => l.trim() !== '');
  if (first === undefined) return [];
  const out = [];
  const n = [...first.trim()].length;
  if (n > max) out.push(`first line is ${n} characters (limit ${max}): it will be cut before …see more`);
  if (!/\p{Nd}/u.test(first)) out.push('first line has no number');
  return out;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    if (!ctx.art.teaser) return [];
    const copy = extractTeaserCopy(readFileSync(ctx.art.teaser, 'utf8'));
    const max = ctx.rule.params?.maxChars ?? 140;
    return line1Problems(copy, max).map(msg => ({ file: relative(ctx.root, ctx.art.teaser), msg }));
  },
};
