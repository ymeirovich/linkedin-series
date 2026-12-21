// @ts-check
// Purpose: write the pass and fail fixtures that tools/ci/fixtures.mjs runs every rule against, from one table
//          (SPECS). Fixtures are generated, never edited by hand: fix this table, then run it again.
// Usage: node tools/ci/build-fixtures.mjs [R03 …]     (no ids = every id in SPECS; also: npm run fixtures)
//        buildFixtures(outDir, ids) is imported by tools/ci/test/build-fixtures.test.mjs, which checks that the
//        committed tools/ci/fixtures/ equals what this file writes.
// Output: one line per rule (`R03 pass 1 file · fail 1 file`) and a total line, at most 20 lines.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS_SOURCE, seriesJs } from '../cards.mjs';
import { compositionHash, loadSeries } from './lib.mjs';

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

/**
 * A minimal composition page: the shell every composition fixture repeats.
 * @param {string} body @param {string} [head] extra lines inside <head> @returns {string}
 */
export function page(body, head = '') {
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n${head}</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

/** Put composition files under `animation/`. @param {Files} files @returns {Files} */
export function anim(files) {
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [`animation/${k}`, v]));
}

/**
 * render-record.json for a composition: the hash is computed from the files by compositionHash (lib.mjs), over an
 * in-memory build written to a temp dir, so it can never be typed by hand and never depends on the write order.
 * @param {Files} comp composition files keyed relative to animation/ @param {number} durationSec @returns {object}
 */
export function renderRecord(comp, durationSec) {
  const tmp = mkdtempSync(join(tmpdir(), 'fixture-comp-'));
  try {
    for (const [path, content] of Object.entries(comp)) {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      writeFileSync(join(tmp, path), typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
    }
    return {
      video: 'fixture.mp4', sha256: '0'.repeat(64), durationSec, compositionSha256: compositionHash(tmp),
      checks: { frame0: true, lastFrame: true, audio: true },
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const CAPTION_DIV = '<div id="captions">words on screen</div>';
const R17_COMP = { 'index.html': page(CAPTION_DIV) };
const R15_BASE = { 'index.html': page(CAPTION_DIV, '<script src="shared/series.js"></script>\n<script src="shared/series-cards.js"></script>\n<script>SeriesCards.closing(window.SERIES);</script>\n') };
const R15_SERIES = { 'shared/series.js': seriesJs(loadSeries(ROOT)) };
const R32_COMP = {
  'index.html': page(CAPTION_DIV),
  'timing.js': '// GENERATED by tools/narration/narrate.mjs from measured TTS audio. Do not hand-edit.\nwindow.PVM = { total: 10 };\n',
};
/** @param {boolean} pass @returns {object} a record as tools/narration/narrate.mjs writes it */
function measureRecord(pass) {
  return pass
    ? { lufs: -16.1, true_peak_dbtp: -2.4, silences: [], pass: true, reason: '', wav_sha256: 'a'.repeat(64) }
    : { lufs: -24.3, true_peak_dbtp: -2.4, silences: [], pass: false, reason: 'LUFS -24.3 is not within \u00B11 of -16', wav_sha256: 'a'.repeat(64) };
}
const R34_POST = {
  opening: { title: 'Budgets that hold', problem: 'My AI runs keep overspending.', promise: 'Here is how I stopped it.' },
  closing: { recap: 'Runs overspent because budgets were guesses; computing them from steps fixed that.' },
};
const R34_HEAD = '<script src="shared/series.js"></script>\n<script src="shared/post.js"></script>\n<script src="shared/series-cards.js"></script>\n<script>SeriesCards.opening(stage, master, 0, B.beats.s03);</script>\n<script>SeriesCards.closing(stage, master, B.beats.s04, B.total);</script>\n';
/** @param {number} thirdStart when the third sentence starts, i.e. when the promise ends @returns {Files} */
const r34Comp = thirdStart => ({
  'index.html': page(CAPTION_DIV, R34_HEAD),
  'timing.js': `// GENERATED by tools/narration/narrate.mjs from measured TTS audio. Do not hand-edit.\nwindow.OPN = { total: 30, beats: { s01: 0.4, s02: 3.1, s03: ${thirdStart}, s04: 24 } };\n`,
  'narration/sentences.json': { timingGlobal: 'OPN', sentences: [
    { id: 's01', scene: 'opening', text: R34_POST.opening.problem },
    { id: 's02', scene: 'opening', text: R34_POST.opening.promise },
    { id: 's03', scene: 'scene1', text: 'Four runs spent more than I had planned.' },
    { id: 's04', scene: 'closing', text: R34_POST.closing.recap },
  ] },
});
const R14_STAMP = '<p>A fixed line of text.</p>';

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
  R09: {
    pass: anim({ 'index.html': page('<p class="t">Big enough.</p>', '<style>.t { font-size: 28px; }</style>\n') }),
    fail: { ...anim({ 'index.html': page('<p class="t">Too small.</p>', '<style>.t { font-size: 20px; }</style>\n') }), 'fixture.json': { expect: 'under the 26px floor' } },
  },
  R10: {
    pass: anim({ 'index.html': page('<p class="t">Signal text.</p>', '<style>.t { color: var(--yz-signal); background: var(--yz-signal-dim); }</style>\n') }),
    fail: { ...anim({ 'index.html': page('<p class="t">Dim text.</p>', '<style>.t { color: var(--yz-signal-dim); }</style>\n') }), 'fixture.json': { expect: 'used as text colour' } },
  },
  R11: {
    pass: anim({ 'index.html': page(CAPTION_DIV), 'scene-1.html': page('<div class="box" style="position: absolute; top: 400px;">Scene one.</div>') }),
    fail: { ...anim({ 'index.html': page(CAPTION_DIV), 'scene-1.html': page('<div class="box" style="position: absolute; top: 950px;">Scene one.</div>') }), 'fixture.json': { expect: 'inside the caption band' } },
  },
  R12: {
    pass: anim({ 'index.html': page('<p class="t">Own tokens.</p>', '<style>.t { background: var(--yz-ink); }</style>\n') }),
    fail: { ...anim({ 'index.html': page('<p class="t">Borrowed token.</p>', '<style>.t { background: var(--sa-brand); }</style>\n') }), 'fixture.json': { expect: 'employer token' } },
  },
  R13: {
    pass: anim({ 'index.html': page('<p>Local script.</p>', '<script src="vendor/a.js"></script>\n') }),
    fail: { ...anim({ 'index.html': page('<p>Remote script.</p>', '<script src="https://x.invalid/a.js"></script>\n') }), 'fixture.json': { expect: 'loads from the network' } },
  },
  R14: {
    pass: anim({
      'index.html': page(R14_STAMP), 'shared/timing.js': 'window.TIMING = { scenes: [0, 10] };\n',
      'build-timing.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync('shared/timing.js', 'window.TIMING = { scenes: [0, 10] };\\n');\n",
    }),
    fail: { ...anim({ 'index.html': page(R14_STAMP), 'shared/timing.js': 'window.TIMING = { scenes: [0, 10] };\n' }), 'fixture.json': { expect: 'no generator script' } },
  },
  R15: {
    pass: anim({ ...R15_BASE, ...R15_SERIES, 'shared/series-cards.js': readFileSync(join(ROOT, CARDS_SOURCE), 'utf8') }),
    fail: { ...anim({ ...R15_BASE, ...R15_SERIES }), 'fixture.json': { expect: 'no shared/series-cards.js' } },
  },
  R16: {
    pass: anim({ 'index.html': page(CAPTION_DIV) }),
    fail: { ...anim({ 'index.html': page('<div id="title">no subtitles here</div>') }), 'fixture.json': { expect: 'no caption element' } },
  },
  R17: {
    pass: { ...anim(R17_COMP), 'animation/render-record.json': renderRecord(R17_COMP, 60) },
    fail: { ...anim(R17_COMP), 'animation/render-record.json': renderRecord(R17_COMP, 10), 'fixture.json': { expect: 'outside 30-120s' } },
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
  R27: {
    pass: { 'linkedin-teaser.md': teaser('A short post with 3 plain lines and no hidden characters.') },
    fail: { 'linkedin-teaser.md': teaser('A short post with a zero\u200Bwidth space hidden in it.'), 'fixture.json': { expect: 'invisible character U+200B' } },
  },
  R28: {
    pass: { 'linkedin-teaser.md': teaser('We checked 12 posts and found 3 hidden characters.\n\nThe rest of the post follows here.') },
    fail: { 'linkedin-teaser.md': teaser(`${words(25)} 12\n\nThe rest of the post follows here.`), 'fixture.json': { expect: 'first line is' } },
  },
  R29: {
    pass: { 'linkedin-teaser.md': teaser('We checked 12 posts.\n\nThree had a long paragraph. Two had a wall of text. The rest were fine.\n\nRead how: [SUBSTACK LINK]') },
    fail: {
      'linkedin-teaser.md': teaser('We checked 12 posts.\n\nOne. Two. Three. Four. Five. Six. Seven sentences? Yes.\n\nRead how: [SUBSTACK LINK]'),
      'fixture.json': { expect: 'paragraph starting "One. Two. Three. Four. Five.…" has 8 sentences (limit 5)' },
    },
  },
  R30: {
    pass: { 'linkedin-teaser.md': teaser("We checked 12 posts \u2014 it isn't a long list, and we didn't find a range of 90-140 words.") },
    fail: { 'linkedin-teaser.md': teaser('We checked 12 posts \u2013 none had the dash we expected.'), 'fixture.json': { expect: 'en dash' } },
  },
  R31: {
    pass: {
      'linkedin-teaser.md': teaser('A client told me \u201Cwe never read the release notes anyway\u201D and I kept the label "ready" on the file.'),
      'ev.md': '# Evidence\n\nClient call, 12 March: "we never read the   release notes anyway".\n',
      'fixture.json': { evidence: ['ev.md'] },
    },
    fail: {
      'linkedin-teaser.md': teaser('A client told me "we never read the release notes anyway" and moved on.'),
      'ev.md': '# Evidence\n\nClient call, 12 March: "we never open the release notes anyway".\n',
      'fixture.json': { evidence: ['ev.md'], expect: 'is not word for word in the evidence files' },
    },
  },
  R32: {
    pass: {
      ...anim(R32_COMP),
      'animation/narration.measure.json': measureRecord(true),
    },
    fail: {
      ...anim(R32_COMP),
      'animation/narration.measure.json': measureRecord(false),
      'fixture.json': { expect: 'narration measure did not pass' },
    },
  },
  R34: {
    pass: { ...anim(r34Comp(5.2)), 'fixture.json': { post: R34_POST } },
    fail: { ...anim(r34Comp(11.4)), 'fixture.json': { post: R34_POST, expect: 'later than 10s' } },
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
