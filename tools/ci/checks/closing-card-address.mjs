// @ts-check
// Purpose: R15 — the composition shows the Substack address on its closing card, read from config/series.json or written out.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { compositionFiles } from '../lib.mjs';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const host = ctx.series.substack.host;
    const found = compositionFiles(ctx.art.composition).some(f => {
      const t = readFileSync(f, 'utf8');
      return t.includes(host) || t.includes('series.json');
    });
    return found ? [] : [{ file: relative(ctx.root, ctx.art.composition), msg: `no closing card with ${host}` }];
  },
};
