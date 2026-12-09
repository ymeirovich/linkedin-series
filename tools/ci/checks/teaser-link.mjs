// @ts-check
// Purpose: R04 — the post copy's last line carries the Substack link (placeholder allowed in drafts, reported as MED).
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { extractTeaserCopy } from '../lib.mjs';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const { url, placeholder } = ctx.series.substack;
    const lines = extractTeaserCopy(readFileSync(ctx.art.teaser, 'utf8')).split('\n').filter(l => l.trim());
    const last = lines[lines.length - 1] || '';
    const file = relative(ctx.root, ctx.art.teaser);
    if (last.includes(url)) return [];
    if (last.includes(placeholder)) return [{ level: 'MED', file, msg: `last line still has the placeholder ${placeholder}` }];
    return [{ file, msg: `last line has no Substack link (${url})` }];
  },
};
