// @ts-check
// Purpose: unit tests for tools/ci/lib.mjs (prose parsing, numbers, rule validation, composition hash).
// Usage: node --test tools/ci/test/
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  articleBody, compositionHash, extractNumbers, extractTeaserCopy, gateFor, loadOpeners, loadRules, numberInEvidence, validatePosts, validateRules, validateWaivers, wordCount,
} from '../lib.mjs';

test('extractTeaserCopy takes the lines between "**Post copy" and the first ---', () => {
  const md = '# Week 5\n\n**Post copy:**\n\nFirst line.\n\nLast line [SUBSTACK LINK]\n\n---\n\n**Attach:** x.mp4\n';
  assert.equal(extractTeaserCopy(md), 'First line.\n\nLast line [SUBSTACK LINK]');
});

test('extractTeaserCopy falls back to the text after the first heading', () => {
  assert.equal(extractTeaserCopy('# Title\nBody here\n---\nnotes'), 'Body here');
});

test('articleBody drops headings; wordCount counts words with letters or digits', () => {
  const body = articleBody('# Title\n\nOne two three.\n\n## Section\n\nFour — five.');
  assert.equal(wordCount(body), 5);
});

test('extractNumbers keeps facts, skips small counts, code spans, URLs and file names', () => {
  const text = 'Four scenes. 48 topics and 6,898 sheets cost 8.0M. Ratio 5.43x, 2 steps. `v12_report.md` https://a.b/123 x_99.mp4';
  assert.deepEqual(extractNumbers(text).map(n => n.value), ['48', '6898', '8.0', '5.43']);
});

test('extractNumbers skips structural labels such as "Topic 3.4" and "Module 12"', () => {
  assert.deepEqual(extractNumbers('Topic 3.4 and Module 12 cost 35 reads').map(n => n.value), ['35']);
});

test('numberInEvidence matches thousands separators and refuses partial digits', () => {
  assert.equal(numberInEvidence('6898', 'we found 6,898 contact sheets'), true);
  assert.equal(numberInEvidence('5.43', 'a 5.43x reduction'), true);
  assert.equal(numberInEvidence('43', 'a 5.43x reduction'), false);
  assert.equal(numberInEvidence('48', '148 topics'), false);
});

test('validateRules reports a rule without a home and accepts a complete one', () => {
  const root = mkdtempSync(join(tmpdir(), 'rules-'));
  mkdirSync(join(root, 'checks'));
  writeFileSync(join(root, 'checks', 'ok.mjs'), 'export default {}');
  const good = { id: 'R01', theme: 't', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['teaser'], check: 'ok', sources: ['x'],
    condition: 'c', action: 'a', owner: 'yitzchak', review_by: '2027-03-10', version: 1, fixtures: { pass: 'p', fail: 'f' } };
  const noHome = { ...good, id: 'R02', check: 'missing' };
  const badCard = { ...good, id: 'R03', type: 'card', tier: 'auto', check: undefined };
  const problems = validateRules(/** @type {any} */ ([good, noHome, badCard]), root, join(root, 'checks'));
  assert.ok(problems.some(p => p.startsWith('R02') && p.includes('not found')));
  assert.ok(problems.some(p => p.startsWith('R03') && p.includes('tier ask')));
  assert.ok(!problems.some(p => p.startsWith('R01')));
});

test('compositionHash changes when a scene changes and ignores vendor and renders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comp-'));
  mkdirSync(join(dir, 'scenes')); mkdirSync(join(dir, 'vendor')); mkdirSync(join(dir, 'renders'));
  writeFileSync(join(dir, 'index.html'), '<div id="caption"></div>');
  writeFileSync(join(dir, 'scenes', 'scene1.js'), 'a');
  const h1 = compositionHash(dir);
  writeFileSync(join(dir, 'vendor', 'gsap.min.js'), 'lib');
  writeFileSync(join(dir, 'renders', 'meta.json'), '{}');
  assert.equal(compositionHash(dir), h1);
  writeFileSync(join(dir, 'scenes', 'scene1.js'), 'b');
  assert.notEqual(compositionHash(dir), h1);
});

test('compositionHash ignores what the video runner writes (video-run.json, hyperframes-check.json), so a record stays valid after the run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'comp-'));
  writeFileSync(join(dir, 'index.html'), '<div id="caption"></div>');
  const h1 = compositionHash(dir);
  writeFileSync(join(dir, 'render-record.json'), '{}');
  writeFileSync(join(dir, 'video-run.json'), '{"steps":[]}');
  writeFileSync(join(dir, 'hyperframes-check.json'), '{"ok":true}');
  assert.equal(compositionHash(dir), h1);
  writeFileSync(join(dir, 'video-run.json'), '{"steps":[1]}');
  assert.equal(compositionHash(dir), h1);
});

const SERIES = { enforcedStatuses: ['ready', 'scheduled', 'published'] };
const WAIVERS = [{ slug: 'wk-01', reason: 'older than the rules', review_by: '2027-03-31' }];
const gate = (/** @type {string} */ slug, /** @type {string} */ status, /** @type {string} */ today) =>
  gateFor(/** @type {any} */ ({ slug, status }), SERIES, WAIVERS, today);

test('gateFor: a draft is not enforced, a ready post is enforced and not waived', () => {
  assert.deepEqual(gate('wk-09', 'draft', '2026-12-14'), { enforced: false, waived: false, waiver: null });
  assert.deepEqual(gate('wk-09', 'ready', '2026-12-14'), { enforced: true, waived: false, waiver: null });
});

test('gateFor: a published post with an unexpired waiver is waived, with an expired one it is gated again', () => {
  const waived = gate('wk-01', 'published', '2027-03-31');
  assert.equal(waived.enforced, true);
  assert.equal(waived.waived, true);
  assert.equal(waived.waiver?.review_by, '2027-03-31');
  const expired = gate('wk-01', 'published', '2027-04-01');
  assert.equal(expired.enforced, true);
  assert.equal(expired.waived, false);
});

test('validateWaivers reports an unknown slug, an empty reason and a bad date', () => {
  const posts = /** @type {any} */ ([{ slug: 'wk-01' }]);
  assert.deepEqual(validateWaivers(WAIVERS, posts), []);
  assert.ok(validateWaivers([{ slug: 'wk-99', reason: 'r', review_by: '2027-03-31' }], posts).some(p => p.includes('no post with that slug')));
  assert.ok(validateWaivers([{ slug: 'wk-01', reason: 'r', review_by: '2027-02-30' }], posts).some(p => p.includes('review_by must be a date')));
  assert.ok(validateWaivers([{ slug: 'wk-01', reason: ' ', review_by: '2027-03-31' }], posts).some(p => p.includes('no reason')));
});

const POST_SERIES = { postTypes: ['proof', 'opinion', 'teach', 'story'], linkPlacements: ['post-end', 'first-comment', 'none'] };
const PUBLISHED = { slug: 'wk-01', status: 'published', post_type: 'teach', link_placement: 'post-end', opener: null,
  published_at: '2026-08-29', post_url: 'https://www.linkedin.com/posts/x-123/' };
const checkPosts = (/** @type {any[]} */ posts) => validatePosts(posts, POST_SERIES);

test('validatePosts: a good published post and a draft with none of the new fields have no problems', () => {
  assert.deepEqual(checkPosts([PUBLISHED]), []);
  assert.deepEqual(checkPosts([{ slug: 'wk-09', status: 'draft' }]), []);
});

test('validatePosts: a published post missing post_url, published_at or link_placement is named', () => {
  const { post_url, ...noUrl } = PUBLISHED;
  assert.ok(checkPosts([noUrl]).some(p => p.includes('wk-01') && p.includes('post_url')));
  assert.ok(checkPosts([{ ...PUBLISHED, post_url: 'https://example.com/x' }]).some(p => p.includes('post_url')));
  const { link_placement, ...noPlacement } = PUBLISHED;
  assert.ok(checkPosts([noPlacement]).some(p => p.includes('link_placement')));
  const { post_type, ...noType } = PUBLISHED;
  assert.deepEqual(checkPosts([noType]), []);
});

test('validatePosts: a bad published_at, an unknown post_type or link_placement and a blank opener are reported', () => {
  assert.ok(checkPosts([{ ...PUBLISHED, published_at: '2026-02-30' }]).some(p => p.includes('published_at')));
  assert.ok(checkPosts([{ ...PUBLISHED, post_type: 'rant' }]).some(p => p.includes('post_type "rant"')));
  assert.ok(checkPosts([{ ...PUBLISHED, link_placement: 'bio' }]).some(p => p.includes('link_placement "bio"')));
  assert.ok(checkPosts([{ ...PUBLISHED, opener: ' ' }]).some(p => p.includes('opener')));
});

test('validatePosts: an opener is null or a catalogue id; an unknown one is named', () => {
  assert.deepEqual(checkPosts([{ ...PUBLISHED, opener: 'number-reveal' }]), []);
  assert.deepEqual(checkPosts([{ ...PUBLISHED, opener: null }]), []);
  assert.deepEqual(checkPosts([{ slug: 'wk-09', status: 'draft' }]), []);
  const bad = checkPosts([{ ...PUBLISHED, opener: 'cold-number' }]);
  assert.ok(bad.some(p => p.includes('wk-01') && p.includes('opener "cold-number" is not in config/catalogues/openers.yaml')));
  assert.deepEqual(validatePosts([{ ...PUBLISHED, opener: 'a-b' }], POST_SERIES, ['a-b']), []);
});

test('loadOpeners: the shipped catalogue has the eight stable ids, and a missing or empty file is a clear error', () => {
  assert.deepEqual(loadOpeners(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')), ['number-reveal', 'mistake-confession', 'before-after', 'receipt', 'time-anchor', 'comparison', 'myth-bust', 'story-cold-open']);
  const root = mkdtempSync(join(tmpdir(), 'openers-'));
  assert.throws(() => loadOpeners(root), /config\/catalogues\/openers\.yaml not found/);
  mkdirSync(join(root, 'config/catalogues'), { recursive: true });
  writeFileSync(join(root, 'config/catalogues/openers.yaml'), 'openers: []\n');
  assert.throws(() => loadOpeners(root), /must hold an "openers" list/);
});

test('R35 is a judged HIGH rule on the post, article and narration with a rubric that exists', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const r = loadRules(root).find((/** @type {any} */ x) => x.id === 'R35');
  assert.ok(r, 'R35 exists');
  assert.equal(r.type, 'judged'); assert.equal(r.level, 'HIGH'); assert.equal(r.owner, 'yitzchak');
  assert.deepEqual(r.applies_to, ['teaser', 'article', 'narration']);
  assert.equal(r.rubric, 'rubrics/audience-baseline.md'); assert.ok(existsSync(join(root, r.rubric)));
});

test('validatePosts: video_max_sec is a positive number up to the ceiling (150)', () => {
  assert.deepEqual(checkPosts([{ slug: 'b', status: 'draft', video_max_sec: 150 }]), []);
  assert.deepEqual(checkPosts([{ slug: 'b', status: 'draft', video_max_sec: 90 }]), []);
  assert.ok(checkPosts([{ slug: 'b', status: 'draft', video_max_sec: 151 }]).some(p => p.includes('b') && p.includes('video_max_sec 151') && p.includes('150')));
  for (const bad of ['150', 0, -5, NaN, null]) assert.ok(checkPosts([{ slug: 'b', status: 'draft', video_max_sec: bad }]).some(p => p.includes('video_max_sec must be')), String(bad));
});
