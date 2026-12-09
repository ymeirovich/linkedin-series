// @ts-check
// Purpose: R18 — the LinkedIn file names the video (or document) to attach.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const md = readFileSync(ctx.art.teaser, 'utf8');
    return /\*\*Attach|\.mp4\b|\.pdf\b/i.test(md) ? [] : [{ file: relative(ctx.root, ctx.art.teaser), msg: 'no attachment named' }];
  },
};
