// @ts-check
// Purpose: unit tests for post formats: the LinkedIn-only check (R26) and rule validation of `formats`.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { linkedinOnlyProblems } from '../checks/linkedin-only-post.mjs';
import noHashtags from '../checks/no-hashtags.mjs';
import { artifactsFor, formatOf, loadVocabulary, missingRequired, presentKinds, validateRules, validateVocabulary } from '../lib.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHECKS = join(REPO, 'tools/ci/checks');

const POST = (body, comment) => `# T\n\n**Post copy:**\n\n${body}\n\n---\n\n**First comment:**\n\n${comment}\n`;

test('a LinkedIn-only post under the limit with linked sources passes', () => {
  assert.deepEqual(linkedinOnlyProblems(POST('A short post.', '1. Source https://example.org/a'), 3000), []);
});

test('over the character limit, or sources without links, are reported', () => {
  const long = 'x'.repeat(3001);
  assert.equal(linkedinOnlyProblems(POST(long, 'https://example.org'), 3000).length, 1);
  assert.match(linkedinOnlyProblems(POST('ok', '1. A book, no link'), 3000)[0], /no source links/);
  assert.match(linkedinOnlyProblems('# T\n\n**Post copy:**\n\nok\n', 3000)[0], /no "First comment"/);
});

test('posts default to the article format', () => {
  assert.equal(formatOf(/** @type {any} */ ({ slug: 'a' })), 'article');
  assert.equal(formatOf(/** @type {any} */ ({ slug: 'a', format: 'linkedin-only' })), 'linkedin-only');
});

test('validateRules rejects an unknown format', () => {
  const root = mkdtempSync(join(tmpdir(), 'fmt-'));
  mkdirSync(join(root, 'checks'));
  writeFileSync(join(root, 'checks', 'ok.mjs'), 'export default {}');
  const rule = { id: 'R01', theme: 't', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['teaser'], check: 'ok', sources: ['x'], formats: ['tiktok'] };
  assert.ok(validateRules(/** @type {any} */ ([rule]), root, join(root, 'checks')).some(p => p.includes('formats')));
});

/** A temp repo root holding a copy of this repo's vocabulary files, which `edit` may change. */
function tempVocabularyRoot(edit = (/** @type {any} */ _kinds) => {}) {
  const root = mkdtempSync(join(tmpdir(), 'vocab-'));
  mkdirSync(join(root, 'config'));
  cpSync(join(REPO, 'config/formats'), join(root, 'config/formats'), { recursive: true });
  const doc = JSON.parse(readFileSync(join(REPO, 'config/artifact-kinds.json'), 'utf8'));
  edit(doc.kinds);
  writeFileSync(join(root, 'config/artifact-kinds.json'), JSON.stringify(doc));
  return root;
}

test('a new format with a new artifact kind needs only config files', () => {
  const root = tempVocabularyRoot(kinds => { kinds.slides = { in: 'post', files: ['slides.md'] }; });
  writeFileSync(join(root, 'config/formats/zz-test.json'), JSON.stringify({
    note: 'test format', format: 'zz-test', description: 'test', requiredWhenEnforced: ['teaser', 'slides'],
  }));
  const vocab = loadVocabulary(root);
  assert.deepEqual(validateVocabulary(vocab), []);

  const rule = { id: 'R90', theme: 't', tier: 'auto', type: 'script', level: 'HIGH', applies_to: ['slides'], check: 'no-hashtags', formats: ['zz-test'],
    sources: ['x'], condition: 'c', action: 'a', owner: 'yitzchak', review_by: '2027-03-10', version: 1, fixtures: { pass: 'a', fail: 'b' } };
  assert.deepEqual(validateRules(/** @type {any} */ ([rule]), root, CHECKS, vocab), []);

  const withSlides = join(root, 'with');
  const without = join(root, 'without');
  for (const d of [withSlides, without]) { mkdirSync(d); writeFileSync(join(d, 'linkedin-teaser.md'), '# T\n\n**Post copy:**\n\nA clean teaser.\n'); }
  writeFileSync(join(withSlides, 'slides.md'), '# Deck\n\nGreat deck #launch\n');
  const post = (/** @type {string} */ dir) => ({ slug: 'zz', title: 'zz', status: 'draft', dir, format: 'zz-test' });

  const art = artifactsFor(root, post('with'), vocab);
  assert.equal(art.slides, join(withSlides, 'slides.md'));
  assert.ok(presentKinds(art, ['slides'], vocab).includes('slides'));
  assert.deepEqual(missingRequired(art, 'zz-test', vocab), []);
  const found = noHashtags.run({ root, post: post('with'), art, rule, series: {} });
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /#launch/);

  assert.deepEqual(missingRequired(artifactsFor(root, post('without'), vocab), 'zz-test', vocab), ['slides']);
});

test('no format name, artifact kind list or output file name is a literal in lib, run or fixtures', () => {
  const kinds = JSON.parse(readFileSync(join(REPO, 'config/artifact-kinds.json'), 'utf8')).kinds;
  const vocab = loadVocabulary(REPO);
  const fileNames = Object.values(kinds).flatMap((/** @type {any} */ l) => [...(l.files || []), l.dirWith, l.file].filter(Boolean));
  const formatNames = Object.keys(vocab.formats).filter(n => !(n in kinds));
  assert.ok(fileNames.length >= 5 && formatNames.length >= 1);
  for (const f of ['lib.mjs', 'run.mjs', 'fixtures.mjs']) {
    const code = readFileSync(join(REPO, 'tools/ci', f), 'utf8').split('\n')
      .filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l)).map(l => l.replace(/\s\/\/.*$/, '')).join('\n');
    for (const name of [...fileNames, ...formatNames]) {
      assert.ok(!new RegExp(`['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(code), `${f} holds "${name}" as a string literal`);
    }
  }
});

test('the two existing formats load with the values the checker had in code', () => {
  const vocab = loadVocabulary(REPO);
  assert.deepEqual(validateVocabulary(vocab), []);
  assert.deepEqual(Object.keys(vocab.kinds), ['teaser', 'article', 'narration', 'composition', 'render']);
  assert.deepEqual(Object.keys(vocab.formats).sort(), ['article', 'linkedin-only']);
  assert.equal(vocab.defaultFormat, 'article');
  assert.deepEqual(vocab.formats.article.requiredWhenEnforced, ['teaser', 'article', 'narration', 'composition', 'render']);
  assert.deepEqual(vocab.formats['linkedin-only'].requiredWhenEnforced, ['teaser', 'narration', 'composition', 'render']);
  assert.deepEqual(vocab.kinds.teaser.files, ['linkedin-teaser.md', 'linkedin-post.md']);
  assert.deepEqual(vocab.kinds.article.files, ['substack-post.md']);
  assert.deepEqual(vocab.kinds.narration.files, ['narration-script.md', 'foca-narration-import.md']);
  assert.deepEqual(vocab.kinds.composition, { in: 'animation', dirWith: 'index.html' });
  assert.deepEqual(vocab.kinds.render, { in: 'animation', file: 'render-record.json', appliesWhen: 'composition' });
});

test('render counts for rule matching when a composition exists, and for completeness only when its record exists', () => {
  const root = mkdtempSync(join(tmpdir(), 'render-'));
  mkdirSync(join(root, 'p', 'animation'), { recursive: true });
  writeFileSync(join(root, 'p', 'animation', 'index.html'), '<html></html>');
  const post = { slug: 'r', title: 'r', status: 'draft', dir: 'p', animation: 'p/animation' };
  const art = artifactsFor(root, post);
  assert.deepEqual(presentKinds(art, ['render', 'article']), ['render']);
  assert.ok(missingRequired(art, 'linkedin-only').includes('render'));
  writeFileSync(join(root, 'p', 'animation', 'render-record.json'), '{}');
  assert.ok(!missingRequired(art, 'linkedin-only').includes('render'));
});

test('validateVocabulary reports an inconsistent vocabulary', () => {
  const root = tempVocabularyRoot(kinds => { kinds.bad = { in: 'cloud' }; kinds.render.appliesWhen = 'nothing'; });
  writeFileSync(join(root, 'config/formats/two.json'), JSON.stringify({ format: 'other', default: true, requiredWhenEnforced: ['teaser', 'ghost'] }));
  const problems = validateVocabulary(loadVocabulary(root)).join('\n');
  assert.match(problems, /kind "bad": "in" must be one of/);
  assert.match(problems, /appliesWhen names unknown kind "nothing"/);
  assert.match(problems, /exactly one format must have "default": true \(found 2\)/);
  assert.match(problems, /two\.json: "format" must be "two"/);
  assert.match(problems, /two\.json: requiredWhenEnforced names unknown kind "ghost"/);
});
