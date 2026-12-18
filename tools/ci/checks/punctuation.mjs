// @ts-check
// Purpose: R30 — the punctuation forms his edited text uses: an em dash is the dash, and one line keeps one apostrophe form. Flags only; never rewrites.
// Usage: loaded by tools/ci/run.mjs; `node tools/ci/checks/punctuation.mjs <file>…` prints the findings.
// Output: Finding[]; in file mode one line per finding.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Blank out fenced code and inline code, keeping line numbers. @param {string} text */
function withoutCode(text) {
  let fenced = false;
  return text.split('\n').map(l => {
    if (/^\s*(```|~~~)/.test(l)) { fenced = !fenced; return ''; }
    return fenced ? '' : l.replace(/`[^`]*`/g, m => ' '.repeat(m.length));
  });
}

/**
 * @param {string} text @param {{ skip?: RegExp }} [opt] lines to leave out (a teaser's title and attach line)
 * @returns {{ line: number, msg: string }[]}
 */
export function punctuationProblems(text, opt = {}) {
  const out = [];
  withoutCode(text).forEach((l, i) => {
    if (opt.skip?.test(l)) return;
    const line = i + 1;
    // an en dash between digits is a range (90–140), not a dash
    if (/(?<!\d)–|–(?!\d)/u.test(l)) out.push({ line, msg: `line ${line}: en dash "–" used as a dash (his form is the em dash "—")` });
    if (/\S - \S/.test(l)) out.push({ line, msg: `line ${line}: spaced hyphen " - " used as a dash (his form is the em dash "—")` });
    if (l.includes("'") && /[’‘]/u.test(l)) out.push({ line, msg: `line ${line}: mixes straight "'" and curly "’" apostrophes` });
  });
  return out;
}

const TEASER_SKIP = /^#\s|^\*\*Attach/;

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    for (const [k, skip] of /** @type {[string, RegExp | undefined][]} */ ([['teaser', TEASER_SKIP], ['article', undefined]])) {
      if (!ctx.art[k]) continue;
      for (const f of punctuationProblems(readFileSync(ctx.art[k], 'utf8'), { skip })) out.push({ file: relative(ctx.root, ctx.art[k]), msg: f.msg });
    }
    return out;
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const f of process.argv.slice(2)) {
    for (const p of punctuationProblems(readFileSync(f, 'utf8'), { skip: /\/linkedin-teaser\.md$/.test(f) ? TEASER_SKIP : undefined })) console.log(`${f}: ${p.msg}`);
  }
}
