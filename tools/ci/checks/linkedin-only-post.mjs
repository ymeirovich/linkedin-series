// @ts-check
// Purpose: R26 — a LinkedIn-only post (no Substack article) stays under LinkedIn's character limit and lists its
//          sources, with links, in a "First comment" section to post right after it.
// Usage: loaded by tools/ci/run.mjs for posts whose format is linkedin-only.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { extractTeaserCopy } from '../lib.mjs';

/**
 * @param {string} md the whole LinkedIn file
 * @param {number} maxChars
 * @returns {string[]} problems
 */
export function linkedinOnlyProblems(md, maxChars) {
  const out = [];
  const chars = [...extractTeaserCopy(md)].length;
  if (chars > maxChars) out.push(`post copy is ${chars} characters (LinkedIn allows ${maxChars})`);
  const lines = md.split('\n');
  const start = lines.findIndex(l => /first comment/i.test(l));
  if (start === -1) out.push('no "First comment" section with the sources');
  else if (!lines.slice(start + 1).some(l => /https?:\/\//.test(l))) out.push('the "First comment" section has no source links');
  return out;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const md = readFileSync(ctx.art.teaser, 'utf8');
    return linkedinOnlyProblems(md, ctx.rule.params.maxChars).map(msg => ({ file: relative(ctx.root, ctx.art.teaser), msg }));
  },
};
