// @ts-check
// Purpose: R01 — run tools/slop-lint.mjs on the LinkedIn post and the article; findings keep slop-lint's own severity.
// Usage: loaded by tools/ci/run.mjs.
// Output: Finding[].
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';

/** Parse slop-lint's stdout lines like "  [HIGH] banned-phrase:12 — "delve"". @param {string} out */
export function parseSlopLint(out) {
  /** @type {import('../lib.mjs').Finding[]} */
  const findings = [];
  for (const l of out.split('\n')) {
    const m = l.match(/^\s*\[(HIGH|MED|LOW)\]\s+([\w-]+)(?::(\d+))?\s+—\s+(.*)$/);
    if (m) findings.push({ level: /** @type {any} */ (m[1]), line: m[3] ? Number(m[3]) : undefined, msg: `${m[2]}: ${m[4]}` });
  }
  return findings;
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const files = ctx.rule.applies_to.map((/** @type {string} */ k) => ctx.art[k]).filter(Boolean);
    const out = [];
    for (const f of files) {
      let stdout = '';
      try {
        stdout = execFileSync(process.execPath, [join(ctx.root, 'tools/slop-lint.mjs'), f], { encoding: 'utf8' });
      } catch (e) {
        stdout = /** @type {any} */ (e).stdout || '';
      }
      for (const x of parseSlopLint(stdout)) out.push({ ...x, file: relative(ctx.root, f) });
    }
    return out;
  },
};
