// @ts-check
// Purpose: R27 — no invisible characters in post, article or narration text; --fix is the one automatic rewrite allowed.
// Usage: loaded by tools/ci/run.mjs; `node tools/ci/checks/invisible-chars.mjs --fix <file>…` removes them.
// Output: Finding[]; in --fix mode one line per file with the count removed.
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// Format characters (zero-width, joiners, word joiner, BOM, bidi controls, soft hyphen), tag characters, no-break spaces.
const INVISIBLE = /[\p{Cf}\u00AD\u{E0000}-\u{E007F}\u00A0\u202F]/gu;

// A zero-width joiner between two emoji (variation selectors and skin tones may sit before it) builds one emoji, e.g. a family; it is not hidden text.
const EMOJI_JOINER = /(?<=\p{Extended_Pictographic}[\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]*)\u200D(?=\p{Extended_Pictographic})/uy;

/** @param {string} text @param {number} at index of a U+200D */
function joinsEmoji(text, at) {
  EMOJI_JOINER.lastIndex = at;
  return EMOJI_JOINER.test(text);
}

/** @param {string} cp */
const label = cp => 'U+' + cp.codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0');

/** @param {string} text @returns {{ cp: string, line: number }[]} */
export function findInvisible(text) {
  const out = [];
  let line = 1;
  let last = 0;
  for (const m of text.matchAll(INVISIBLE)) {
    const at = m.index ?? 0;
    if (m[0] === '\u200D' && joinsEmoji(text, at)) continue;
    for (let i = last; i < at; i++) if (text.charCodeAt(i) === 10) line++;
    last = at;
    out.push({ cp: label(m[0]), line });
  }
  return out;
}

/** Remove the invisible characters; no-break spaces become ordinary spaces. @param {string} text */
export function fixInvisible(text) {
  let n = 0;
  const fixed = text.replace(INVISIBLE, (c, at) => {
    if (c === '\u200D' && joinsEmoji(text, at)) return c;
    n++;
    return c === '\u00A0' || c === '\u202F' ? ' ' : '';
  });
  return { fixed, count: n };
}

export default {
  /** @param {any} ctx */
  run(ctx) {
    const out = [];
    for (const k of ctx.rule.applies_to) {
      if (!ctx.art[k]) continue;
      const text = readFileSync(ctx.art[k], 'utf8');
      for (const f of findInvisible(text)) out.push({ file: relative(ctx.root, ctx.art[k]), msg: `invisible character ${f.cp} on line ${f.line}` });
    }
    return out;
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [flag, ...files] = process.argv.slice(2);
  if (flag !== '--fix' || !files.length) {
    console.error('usage: node tools/ci/checks/invisible-chars.mjs --fix <file>…');
    process.exit(2);
  }
  const dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const f of files) {
    try {
      const { fixed, count } = fixInvisible(dec.decode(readFileSync(f)));
      if (count) writeFileSync(f, fixed);
      console.log(`${f}: removed ${count}`);
    } catch (e) {
      console.error(`${f}: not fixed (${/** @type {Error} */ (e).message})`);
      process.exitCode = 2;
    }
  }
}
