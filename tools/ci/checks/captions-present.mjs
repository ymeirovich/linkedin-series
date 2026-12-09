// @ts-check
// Purpose: R16 — the composition has a burned-in caption element (LinkedIn autoplays muted).
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const html = readFileSync(join(ctx.art.composition, 'index.html'), 'utf8');
    return /(id|class)=["'][^"']*caption/i.test(html)
      ? [] : [{ file: relative(ctx.root, join(ctx.art.composition, 'index.html')), msg: 'no caption element in index.html' }];
  },
};
