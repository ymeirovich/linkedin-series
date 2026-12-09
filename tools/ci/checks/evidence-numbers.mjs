// @ts-check
// Purpose: R07 — every number in the LinkedIn post and article appears in one of the post's evidence files;
//          a leftover [NEEDS NUMBER] marker is also a finding.
// Usage: loaded by tools/ci/run.mjs. Evidence files are listed per post in config/posts.json.
// Output: Finding[] with file and line.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { articleBody, extractNumbers, extractTeaserCopy, lineOf, numberInEvidence } from '../lib.mjs';

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    const missing = ctx.art.evidence.filter((/** @type {string} */ e) => !existsSync(e));
    const allPrivate = missing.length > 0 && missing.length === ctx.art.evidence.length &&
      missing.every((/** @type {string} */ e) => relative(ctx.root, e).startsWith('private/'));
    if (allPrivate) return [{ level: 'LOW', msg: 'evidence is private and not in this checkout; numbers are checked before publishing' }];
    for (const e of missing) out.push({ msg: `evidence file missing: ${relative(ctx.root, e)}` });
    if (ctx.art.evidence.length === 0) out.push({ msg: 'post lists no evidence files in config/posts.json' });
    const evidence = ctx.art.evidence.filter((/** @type {string} */ e) => existsSync(e))
      .map((/** @type {string} */ e) => readFileSync(e, 'utf8')).join('\n');
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      const md = readFileSync(ctx.art[k], 'utf8');
      const file = relative(ctx.root, ctx.art[k]);
      const text = k === 'teaser' ? extractTeaserCopy(md) : articleBody(md);
      if (text.includes('[NEEDS NUMBER]')) out.push({ file, line: lineOf(md, md.indexOf('[NEEDS NUMBER]')), msg: '[NEEDS NUMBER] marker still in place' });
      for (const n of extractNumbers(text)) {
        if (numberInEvidence(n.value, evidence)) continue;
        out.push({ file, line: lineOf(md, Math.max(0, md.indexOf(n.raw))), msg: `"${n.raw}" not found in the evidence files` });
      }
    }
    return out;
  },
};
