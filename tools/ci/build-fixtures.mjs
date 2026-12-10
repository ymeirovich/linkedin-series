// @ts-check
// Purpose: write the pass and fail fixtures that tools/ci/fixtures.mjs runs every rule against, from one table
//          (SPECS). Fixtures are generated, never edited by hand: fix this table, then run it again.
// Usage: node tools/ci/build-fixtures.mjs [R03 …]     (no ids = every id in SPECS; also: npm run fixtures)
//        buildFixtures(outDir, ids) is imported by tools/ci/test/build-fixtures.test.mjs, which checks that the
//        committed tools/ci/fixtures/ equals what this file writes.
// Output: one line per rule (`R03 pass 1 file · fail 1 file`) and a total line, at most 20 lines.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SUBSTACK = JSON.parse(readFileSync(join(ROOT, 'config/series.json'), 'utf8')).substack.url;

/** @typedef {Record<string, string | object>} Files a path inside the fixture directory → text, or an object written as JSON */
/** @typedef {{pass: Files, fail: Files}} Spec */

const WORDS = [
  'table', 'window', 'river', 'paper', 'garden', 'morning', 'bridge', 'candle', 'basket', 'ladder', 'pencil', 'engine',
  'harbor', 'kettle', 'meadow', 'anchor', 'button', 'carpet', 'drawer', 'fabric', 'hammer', 'island', 'jacket', 'lantern',
  'mirror', 'needle', 'orchard', 'pillow', 'quarry', 'ribbon', 'saddle', 'tunnel', 'valley', 'wagon', 'yellow', 'zipper',
];

/**
 * n plain words, the same every time (no randomness, no dates). @param {number} n @param {number} [offset]
 * @returns {string}
 */
export function words(n, offset = 0) {
  return Array.from({ length: n }, (_, i) => WORDS[(i + offset) % WORDS.length]).join(' ');
}

/**
 * A LinkedIn file: title, `**Post copy:**`, the copy, `---`, then optional extra blocks.
 * @param {string} copy @param {string[]} [after] blocks after the `---` (an attach line, a first comment)
 * @returns {string}
 */
export function teaser(copy, after = []) {
  return ['# Fixture post', '', '**Post copy:**', '', copy, '', '---', ...after.flatMap(b => ['', b])].join('\n') + '\n';
}

/**
 * An article of exactly `n` body words in four sections (headings are not counted by the check).
 * @param {number} n @returns {string}
 */
export function article(n) {
  const parts = 4;
  const lines = ['# Fixture article'];
  let used = 0;
  for (let i = 0; i < parts; i++) {
    const take = i === parts - 1 ? n - used : Math.floor(n / parts);
    lines.push('', `## Section ${'ABCD'[i]}`, '', words(take, used));
    used += take;
  }
  return lines.join('\n') + '\n';
}

const REDACTION_ENV = { REDACTION_PATTERNS_JSON: '[{"label":"synthetic-name","regex":"ZZQ\\\\w+","flags":"i"}]' };

// R01 pass: short, varied, plain; one admitted mistake; digits and a file name as anchors.
const R01_COPY = [
  'I shipped the first draft with a mistake in it. I had counted 12 clips, but the folder held 9.',
  '',
  'That is a small error, and it took me ten minutes to find because I trusted my own notes instead of opening `clips.json` and reading the list line by line. The count in my head had been stale since Monday, when I deleted 3 test files and told nobody.',
  '',
  'So I check the folder first now.',
  '',
  'Each week I keep a plain log in notes.md. It holds what I changed and what I deleted, plus whatever I still have to test. The log is dull to read, but it saved the second draft, which went out with the right number and a clip that played on the first try.',
  '',
  'Short notes beat good memory.',
].join('\n');

const R01_ARTICLE = [
  '# Counting what is in the folder',
  '',
  R01_COPY,
  '',
  'The fix took one line. I wrote a small script that lists the clips and prints the count, so the number in the post comes from the folder and not from me.',
  '',
  'It still fails on days when I forget to run it. That happened on a Friday, with 4 posts waiting.',
  '',
  'Now the script runs before every export. I stopped counting by hand.',
].join('\n') + '\n';

/** @type {Record<string, Spec>} */
export const SPECS = {
  R01: {
    pass: { 'linkedin-teaser.md': teaser(R01_COPY), 'substack-post.md': R01_ARTICLE },
    fail: {
      'linkedin-teaser.md': teaser('This week we decided to delve into the numbers behind the weekly series.'),
      'fixture.json': { expect: 'banned-phrase' },
    },
  },
  R02: {
    pass: { 'linkedin-teaser.md': teaser('A plain sentence with no private names in it.'), 'fixture.json': { env: REDACTION_ENV } },
    fail: {
      'linkedin-teaser.md': teaser('A sentence that mentions ZZQfoo in the middle of it.'),
      'fixture.json': { env: REDACTION_ENV, expect: 'synthetic-name' },
    },
  },
  R03: {
    pass: { 'linkedin-teaser.md': teaser(words(110)) },
    fail: { 'linkedin-teaser.md': teaser(words(20)), 'fixture.json': { expect: 'post copy is' } },
  },
  R04: {
    pass: { 'linkedin-teaser.md': teaser(`A short post that ends on the link.\n\nThe full piece is here: ${SUBSTACK}`) },
    fail: {
      'linkedin-teaser.md': teaser('A short post that ends without any link.'),
      'fixture.json': { expect: 'no Substack link' },
    },
  },
  R05: {
    pass: { 'linkedin-teaser.md': teaser('A short post with no tags anywhere in it.') },
    fail: { 'linkedin-teaser.md': teaser('A short post that ends with #growth as a tag.'), 'fixture.json': { expect: 'hashtag' } },
  },
  R06: {
    pass: { 'substack-post.md': article(1000) },
    fail: { 'substack-post.md': article(100), 'fixture.json': { expect: 'article is' } },
  },
  R07: {
    pass: {
      'linkedin-teaser.md': teaser('We checked 12 files and 85% of them passed.'),
      'ev.md': '# Evidence\n\n12 files checked. 85% passed.\n',
      'fixture.json': { evidence: ['ev.md'] },
    },
    fail: {
      'linkedin-teaser.md': teaser('We checked 12 files and 47% of them failed.'),
      'ev.md': '# Evidence\n\n12 files checked.\n',
      'fixture.json': { evidence: ['ev.md'], expect: 'not found in the evidence files' },
    },
  },
  R08: {
    pass: { 'linkedin-teaser.md': teaser('A short post that talks about the process and says nothing about releases.') },
    fail: { 'linkedin-teaser.md': teaser('The tool shipped as v1.2 last week.'), 'fixture.json': { expect: 'version number' } },
  },
  R18: {
    pass: { 'linkedin-teaser.md': teaser('A short post that names its video.', ['**Attach:** x.mp4']) },
    fail: { 'linkedin-teaser.md': teaser('A short post that names nothing to attach.'), 'fixture.json': { expect: 'no attachment named' } },
  },
  R26: {
    pass: {
      'linkedin-teaser.md': teaser('A short LinkedIn-only post.', ['**First comment:**', 'Sources: https://example.com/source-a']),
      'fixture.json': { format: 'linkedin-only' },
    },
    fail: {
      'linkedin-teaser.md': teaser('A short LinkedIn-only post with no sources listed.'),
      'fixture.json': { format: 'linkedin-only', expect: 'First comment' },
    },
  },
};

/** @param {string} dir @returns {string[]} file paths below dir, relative, with forward slashes, sorted */
function listFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full).map(f => `${name}/${f}`));
    else out.push(name);
  }
  return out;
}

/**
 * Empty and rewrite `<outDir>/<id>/pass/` and `<outDir>/<id>/fail/` from SPECS.
 * @param {string} outDir @param {string[]} [ids] @returns {string[]} files written, relative to outDir
 */
export function buildFixtures(outDir, ids = Object.keys(SPECS)) {
  /** @type {string[]} */
  const written = [];
  for (const id of ids) {
    const spec = SPECS[id];
    if (!spec) throw new Error(`no fixture spec for ${id}`);
    rmSync(join(outDir, id), { recursive: true, force: true });
    for (const side of /** @type {const} */ (['pass', 'fail'])) {
      for (const [path, content] of Object.entries(spec[side])) {
        const file = join(outDir, id, side, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
        written.push(`${id}/${side}/${path}`);
      }
    }
  }
  return written;
}

/** Every file below `<dir>/<id>` for the ids, relative to dir. @param {string} dir @param {string[]} ids */
export function committedFiles(dir, ids) {
  return ids.flatMap(id => { try { return listFiles(join(dir, id)).map(f => `${id}/${f}`); } catch { return []; } });
}

function main() {
  const ids = process.argv.slice(2);
  const use = ids.length ? ids : Object.keys(SPECS);
  const outDir = join(ROOT, 'tools/ci/fixtures');
  let total = 0;
  for (const id of use) {
    const files = buildFixtures(outDir, [id]);
    const n = (/** @type {string} */ side) => files.filter(f => f.startsWith(`${id}/${side}/`)).length;
    console.log(`${id} pass ${n('pass')} file${n('pass') === 1 ? '' : 's'} · fail ${n('fail')} file${n('fail') === 1 ? '' : 's'}`);
    total += files.length;
  }
  console.log(`wrote ${total} files for ${use.length} rule${use.length === 1 ? '' : 's'} into tools/ci/fixtures/`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
