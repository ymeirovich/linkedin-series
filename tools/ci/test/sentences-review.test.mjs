// @ts-check
// Purpose: tests for the narration commands that need no model session: the script parser and sentences.json builder
//          (tools/narration/sentences.mjs) and the review files (tools/narration/review.mjs).
// Usage: node --test tools/ci/test/sentences-review.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildSentences, drift, findScript, parseScript, plainText, run as runSentences, splitSentences } from '../../narration/sentences.mjs';
import { renderHtml, renderMarkdown, rows, run as runReview } from '../../narration/review.mjs';

test('plainText drops markdown marks and keeps link labels', () => {
  assert.equal(plainText('A **bold** [word](http://x.y) and `code`.'), 'A bold word and code.');
});

test('splitSentences splits at sentence ends, not inside numbers or after abbreviations', () => {
  assert.deepEqual(splitSentences('It cost 1.5 times more. That is 6,898 images, e.g. all of them! Done?'),
    ['It cost 1.5 times more.', 'That is 6,898 images, e.g. all of them!', 'Done?']);
});

test('parseScript: blank-line paragraphs are scenes', () => {
  const sc = parseScript('One. Two.\n\nThree.\n\n\nFour. Five.');
  assert.deepEqual(sc.map(s => [s.scene, s.sentences.length]), [['scene1', 2], ['scene2', 1], ['scene3', 2]]);
});

test('parseScript: **Scene N** headings are scenes, other headings are not narrated', () => {
  const sc = parseScript('# Title\n\n**Scene 1**\nHello there. Again.\n\nMore of scene one.\n\n**Scene 2: next**\nLast one.');
  assert.deepEqual(sc.map(s => s.sentences), [['Hello there.', 'Again.', 'More of scene one.'], ['Last one.']]);
  assert.equal(sc[0].scene, 'scene1');
});

test('buildSentences: opening problem and promise first, recap last, ids sequential from s00', () => {
  const list = buildSentences({ script: 'Body one. Body two.', opening: { problem: 'Costs surprise me.', promise: 'Here is how to size them.' }, closing: { recap: 'Compute it.' } });
  assert.deepEqual(list.map(s => [s.id, s.scene, s.text]), [
    ['s00', 'opening', 'Costs surprise me.'], ['s01', 'opening', 'Here is how to size them.'],
    ['s02', 'scene1', 'Body one.'], ['s03', 'scene1', 'Body two.'], ['s04', 'closing', 'Compute it.'],
  ]);
});

test('buildSentences: a script that starts with the opening promise does not repeat it', () => {
  const list = buildSentences({ script: 'The promise.\n\nBody one.', opening: { problem: 'The problem.', promise: 'The promise.' } });
  assert.deepEqual(list.map(s => s.text), ['The problem.', 'The promise.', 'Body one.']);
});

test('buildSentences: no opening or closing fields means the script only', () => {
  assert.deepEqual(buildSentences({ script: 'Only this.' }).map(s => s.scene), ['scene1']);
});

test('buildSentences keeps id, say, beats and stress of an unchanged sentence and gives new ones the next free id', () => {
  const existing = [
    { id: 's00', scene: 'scene1', text: 'Old line.' },
    { id: 's01', scene: 'scene1', text: 'Keep me.', say: 'Keep me, please.', beats: ['Keep'], stress: ['me'] },
  ];
  const list = buildSentences({ script: 'Brand new. Keep me. Old line.', existing });
  assert.deepEqual(list.map(s => s.id), ['s02', 's01', 's00']);
  assert.deepEqual(list[1], { id: 's01', scene: 'scene1', text: 'Keep me.', say: 'Keep me, please.', beats: ['Keep'], stress: ['me'] });
});

test('drift counts changed, gone and reordered sentences; identical lists have none', () => {
  const a = [{ id: 's00', scene: 'x', text: 'One.' }, { id: 's01', scene: 'x', text: 'Two.' }];
  assert.equal(drift(a, a).drift, false);
  const d = drift([{ id: 's00', scene: 'x', text: 'One.' }, { id: 's02', scene: 'x', text: 'Three.' }], a);
  assert.deepEqual([d.added.length, d.removed.length, d.same], [1, 1, 1]);
  const swapped = drift([a[1], a[0]], a);
  assert.equal(swapped.drift, true);
});

/** @param {Record<string, string>} files @returns {string} a repo root holding the files */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'narr-'));
  for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), t); }
  return root;
}
const POSTS = JSON.stringify({ posts: [{ slug: 'p1', title: 'T', status: 'draft', dir: 'drafts/p1', animation: 'anim/p1', opening: { title: 'T', problem: 'Costs surprise me.', promise: 'Here is how to size them.' }, closing: { recap: 'Compute it.' } }] });

test('run writes sentences.json, keeps other keys, and --check reports drift without writing', () => {
  const root = repo({
    'config/posts.json': POSTS,
    'drafts/p1/narration-script.md': '**Scene 1**\nBody one. Body two.\n',
    'anim/p1/narration/sentences.json': JSON.stringify({ timingGlobal: 'ZZ', voice: 'af_heart', sentences: [{ id: 's00', scene: 'scene1', text: 'Body one.', beats: ['Body'] }] }),
  });
  try {
    const before = readFileSync(join(root, 'anim/p1/narration/sentences.json'), 'utf8');
    const c = runSentences(root, 'p1', { check: true });
    assert.equal(c.code, 1);
    assert.match(c.lines[0], /^SENTENCES DRIFT p1 · script 5 sentences in 3 scenes · on disk 1 · same 1 · changed or new 4 · gone 0/);
    assert.equal(readFileSync(join(root, 'anim/p1/narration/sentences.json'), 'utf8'), before);
    const w = runSentences(root, 'p1');
    assert.equal(w.code, 0);
    const doc = JSON.parse(readFileSync(join(root, 'anim/p1/narration/sentences.json'), 'utf8'));
    assert.equal(doc.timingGlobal, 'ZZ');
    assert.deepEqual(doc.sentences.map((/** @type {any} */ s) => s.scene), ['opening', 'opening', 'scene1', 'scene1', 'closing']);
    assert.deepEqual(doc.sentences.find((/** @type {any} */ s) => s.text === 'Body one.').beats, ['Body']);
    assert.equal(runSentences(root, 'p1', { check: true }).code, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('run names a missing post or script', () => {
  const root = repo({ 'config/posts.json': POSTS });
  try {
    assert.throws(() => runSentences(root, 'nope'), /no post "nope"/);
    assert.throws(() => runSentences(root, 'p1'), /no narration script/);
    assert.equal(findScript(join(root, 'drafts/p1')), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const SENT = [
  { id: 's00', scene: 'opening', text: 'Costs <surprise> me.' },
  { id: 's01', scene: 'scene1', text: 'A | pipe.', say: 'A pipe.', stress: ['pipe'] },
];

test('review rows carry start, length, say, stress and a clip link relative to the review folder', () => {
  const list = rows({ sentences: SENT, timing: { beats: { s00: 0.9 } }, from: '/r/drafts/p1', secondsOf: () => 2.5, clipOf: s => (s.id === 's00' ? '/r/anim/p1/narration/s00_ab12.wav' : null) });
  assert.deepEqual(list[0], { id: 's00', scene: 'opening', text: 'Costs <surprise> me.', say: '', stress: [], start: 0.9, seconds: 2.5, clip: '../../anim/p1/narration/s00_ab12.wav' });
  assert.deepEqual([list[1].say, list[1].stress, list[1].start, list[1].clip], ['A pipe.', ['pipe'], null, null]);
});

test('review markdown and html show every sentence, escape text, and put an audio player on each clip and the whole file', () => {
  const list = rows({ sentences: SENT, timing: null, from: '/r/drafts/p1', secondsOf: () => 2.5, clipOf: s => (s.id === 's00' ? '/r/anim/p1/narration/s00_ab12.wav' : null) });
  const m = { slug: 'p1', rows: list, wav: '../../anim/p1/narration.wav', total: 12.34 };
  const md = renderMarkdown(m);
  assert.match(md, /## opening/);
  assert.match(md, /\| s00 \| – \| 2\.50 s \| Costs <surprise> me\. \|/);
  assert.match(md, /A \\\| pipe\./);
  assert.match(md, /\[s00_ab12\.wav\]\(\.\.\/\.\.\/anim\/p1\/narration\/s00_ab12\.wav\)/);
  assert.match(md, /not narrated yet/);
  const html = renderHtml(m);
  assert.match(html, /Costs &lt;surprise&gt; me\./);
  assert.equal((html.match(/<audio /g) || []).length, 2);   // one clip + narration.wav
  assert.match(html, /src="\.\.\/\.\.\/anim\/p1\/narration\.wav"/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('review run writes narration-review.md and .html next to the post copy', () => {
  const root = repo({
    'config/posts.json': POSTS,
    'anim/p1/narration/sentences.json': JSON.stringify({ timingGlobal: 'ZZ', sentences: [{ id: 's00', scene: 'opening', text: 'Hi.' }] }),
    'anim/p1/timing.js': 'window.ZZ = {"total": 3, "beats": {"s00": 0.9}};\n',
  });
  try {
    const r = runReview(root, 'p1');
    assert.match(r.lines[0], /^REVIEW WROTE p1 · 1 sentences · 0 with audio/);
    assert.match(readFileSync(r.md, 'utf8'), /\| s00 \| 0\.90 s \| – \| Hi\. \|/);
    assert.match(readFileSync(r.html, 'utf8'), /No narration\.wav yet/);
    assert.equal(r.md, join(root, 'drafts/p1/narration-review.md'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
