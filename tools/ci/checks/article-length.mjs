// @ts-check
// Purpose: R06 — the article body (headings excluded) is within the word range in rules.yaml.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] (empty when in range).
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { articleBody, wordCount } from '../lib.mjs';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const { min, max } = ctx.rule.params;
    const n = wordCount(articleBody(readFileSync(ctx.art.article, 'utf8')));
    return n >= min && n <= max ? [] : [{ file: relative(ctx.root, ctx.art.article), msg: `article is ${n} words (target ${min}-${max})` }];
  },
};
