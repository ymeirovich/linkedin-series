// @ts-check
// Purpose: R05 — no hashtags in the LinkedIn post copy or the article body.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { articleBody, extractTeaserCopy, lineOf } from '../lib.mjs';

/** @param {string} text */
export function findHashtags(text) {
  return [...text.matchAll(/(?<=^|\s)#[\p{L}][\p{L}\p{N}_]*/gu)].map(m => ({ tag: m[0], line: lineOf(text, m.index ?? 0) }));
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      const md = readFileSync(ctx.art[k], 'utf8');
      const text = k === 'teaser' ? extractTeaserCopy(md) : articleBody(md);
      for (const h of findHashtags(text)) out.push({ file: relative(ctx.root, ctx.art[k]), msg: `hashtag ${h.tag}` });
    }
    return out;
  },
};
