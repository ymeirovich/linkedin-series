// @ts-check
// Purpose: R03 — the LinkedIn post copy is within the word range in rules.yaml.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[] (empty when in range).
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { extractTeaserCopy, wordCount } from '../lib.mjs';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const { min, max } = ctx.rule.params;
    const n = wordCount(extractTeaserCopy(readFileSync(ctx.art.teaser, 'utf8')));
    return n >= min && n <= max ? [] : [{ file: relative(ctx.root, ctx.art.teaser), msg: `post copy is ${n} words (target ${min}-${max})` }];
  },
};
