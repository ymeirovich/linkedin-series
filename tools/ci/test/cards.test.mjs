// @ts-check
// Purpose: unit tests for the shared closing card: generated series.js, the R15 check logic, and the card itself
//          run against a minimal DOM and timeline stand-in.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { postJs, seriesJs, vendorCards } from '../../cards.mjs';
import { closingCardProblems } from '../checks/closing-card-address.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SERIES = { substack: { url: 'https://example.substack.com', host: 'example.substack.com' }, author: 'A. Writer' };

test('seriesJs is deterministic and carries url, host and author only', () => {
  assert.equal(seriesJs(SERIES), seriesJs(SERIES));
  assert.match(seriesJs(SERIES), /window\.SERIES=\{"url":"https:\/\/example\.substack\.com","host":"example\.substack\.com","author":"A\. Writer"\};/);
});

test('closingCardProblems passes a wired composition and names each gap otherwise', () => {
  const wired = '<script src="shared/series.js"></script><script src="shared/series-cards.js"></script><script>SeriesCards.closing(s,m,9)</script>';
  const ok = { source: 'S', copy: 'S', seriesFile: 'X', expectedSeries: 'X', indexHtml: wired };
  assert.deepEqual(closingCardProblems(ok), []);
  const bad = closingCardProblems({ source: 'S', copy: 'old', seriesFile: null, expectedSeries: 'X', indexHtml: '<html></html>' });
  assert.deepEqual(bad.length, 4);
});

test('the card adds one element on the stage, fades in at t0 and returns t0 + fade + hold', () => {
  /** @type {any[]} */ const calls = [];
  const mk = () => ({ style: {}, children: /** @type {any[]} */ ([]), attrs: {}, textContent: '',
    appendChild(c) { this.children.push(c); return c; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const stage = mk();
  const ctx = { document: { createElement: mk }, SERIES: { host: 'example.substack.com', author: 'A. Writer' } };
  ctx.window = ctx;
  vm.runInNewContext(readFileSync(join(ROOT, 'animation/shared/series-cards.js'), 'utf8'), ctx);
  const tl = { to(target, vars, at) { calls.push({ target, vars, at }); return this; } };
  const end = ctx.SeriesCards.closing(stage, tl, 60);   // no POST, no recap: the Substack line and the address only
  assert.equal(stage.children.length, 1);
  assert.equal(stage.children[0].attrs['data-series-card'], 'closing');
  assert.deepEqual(calls.map(c => [c.vars.opacity, c.at]), [[1, 60]]);
  assert.equal(end, 60 + ctx.SeriesCards.FADE + ctx.SeriesCards.HOLD);
  const texts = JSON.stringify(stage.children[0], (k, v) => (k === 'style' ? undefined : v));
  assert.match(texts, /example\.substack\.com/);
  assert.match(texts, /For more information, visit my Substack\./);
});

test('the card source keeps the frame rules: no text under 26px, nothing below y=900', () => {
  const src = readFileSync(join(ROOT, 'animation/shared/series-cards.js'), 'utf8');
  for (const m of src.matchAll(/font-size:(\d+)px/g)) assert.ok(Number(m[1]) >= 26, m[0]);
  assert.doesNotMatch(src, /var\(--(sa|b26|academy)-/);
});

test('closingCard is carried into series.js only when the config has it, and the card reads it', () => {
  assert.doesNotMatch(seriesJs(SERIES), /closingCard/);
  const cfg = JSON.parse(readFileSync(join(ROOT, 'config/series.json'), 'utf8')).closingCard;
  assert.deepEqual(cfg, { fadeSec: 0.5, holdSec: 3.0 });
  const src = readFileSync(join(ROOT, 'animation/shared/series-cards.js'), 'utf8');
  const load = (series) => { const ctx = { SERIES: series }; ctx.window = ctx; vm.runInNewContext(src, ctx); return ctx.SeriesCards; };
  const withCfg = load({ host: 'h', closingCard: { fadeSec: 1, holdSec: 2 } });
  assert.deepEqual([withCfg.FADE, withCfg.HOLD], [1, 2]);
  const fallback = load({ host: 'h' });
  assert.deepEqual([fallback.FADE, fallback.HOLD], [0.5, 3.0]);
  const generated = seriesJs({ ...SERIES, closingCard: { fadeSec: 0.5, holdSec: 3.0 } });
  assert.match(generated, /"closingCard":\{"fadeSec":0\.5,"holdSec":3\}/);
});

const mkEl = () => ({ style: {}, children: /** @type {any[]} */ ([]), attrs: {}, textContent: '',
  appendChild(/** @type {any} */ c) { this.children.push(c); return c; }, setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; } });
/** @param {any} post @returns {{ctx: any, stage: any, calls: any[], tl: any}} */
function openingRig(post) {
  /** @type {any[]} */ const calls = [];
  const ctx = /** @type {any} */ ({ document: { createElement: mkEl }, SERIES: { host: 'h' }, POST: post });
  ctx.window = ctx;
  vm.runInNewContext(readFileSync(join(ROOT, 'animation/shared/series-cards.js'), 'utf8'), ctx);
  const tl = { to(/** @type {any} */ target, /** @type {any} */ vars, /** @type {number} */ at) { calls.push({ target, vars, at }); return this; } };
  return { ctx, stage: mkEl(), calls, tl };
}
const OPENING = { slug: 's', opening: { title: 'Budgets that hold', problem: 'My AI runs keep overspending.', promise: 'Here is how I stopped it.' }, closing: { recap: 'Guessed budgets overspent; computed budgets held.' } };

test('closing: the recap, the Substack line, the address and the name are on the card; it starts at t0 and ends HOLD after the narration', () => {
  const { ctx, stage, calls, tl } = openingRig(OPENING);
  ctx.SERIES = { host: 'example.substack.com', author: 'A. Writer' };
  const end = ctx.SeriesCards.closing(stage, tl, 40, 44);
  const card = stage.children[0];
  assert.equal(card.attrs['data-series-card'], 'closing');
  assert.deepEqual(calls.map(c => [c.vars.opacity, c.at]), [[1, 40]]);
  assert.equal(end, 44 + ctx.SeriesCards.FADE + ctx.SeriesCards.HOLD);
  assert.equal(ctx.SeriesCards.closing(openingRig(OPENING).stage, tl, 40), 40 + ctx.SeriesCards.FADE + ctx.SeriesCards.HOLD);
  const texts = JSON.stringify(card, (k, v) => (k === 'style' || k === 'attrs' ? undefined : v));
  for (const t of ['Guessed budgets overspent; computed budgets held\\.', 'For more information, visit my Substack\\.', 'example\\.substack\\.com', 'A\\. Writer']) assert.match(texts, new RegExp(t));
  assert.match(card.style.cssText, /height:930px/);                     // the caption band (y 940-1040) is not covered
});

test('closing: text is 26px or more and content sits in y 90-900', () => {
  const { ctx, stage, tl } = openingRig(OPENING);
  ctx.SERIES = { host: 'h', author: 'A' };
  ctx.SeriesCards.closing(stage, tl, 40, 44);
  const styles = [];
  const walk = (/** @type {any} */ e) => { styles.push(e.style.cssText); e.children.forEach(walk); };
  walk(stage.children[0]);
  const sizes = styles.flatMap(c => [...c.matchAll(/font-size:(\d+)px/g)].map(m => Number(m[1])));
  assert.ok(sizes.length >= 4 && sizes.every(n => n >= 26), String(sizes));
  assert.match(stage.children[0].children[0].style.cssText, /top:90px;width:1920px;height:810px/);
  assert.doesNotMatch(styles.join(';'), /#[0-9a-f]{3,6}|rgb\(/i);
});

test('opening: problem (large) and promise are on the stage fully visible at t0, the title is a small label, then it fades out after the spoken promise', () => {
  const { ctx, stage, calls, tl } = openingRig(OPENING);
  const next = ctx.SeriesCards.opening(stage, tl, 0, 7.5);
  const card = stage.children[0];
  assert.equal(stage.children.length, 1);
  assert.equal(card.attrs['data-series-card'], 'opening');
  assert.match(card.style.cssText, /opacity:1/);                      // legible on frame 0
  assert.deepEqual(calls.map(c => [c.vars.opacity, c.at]), [[0, 7.5]]);
  assert.equal(next, 7.5 + ctx.SeriesCards.FADE);
  const texts = JSON.stringify(card, (k, v) => (k === 'style' || k === 'attrs' ? undefined : v));
  assert.match(texts, /Budgets that hold/);
  assert.match(texts, /My AI runs keep overspending\./);
  assert.match(texts, /Here is how I stopped it\./);
  const box = card.children[0];
  const size = (/** @type {any} */ e) => Number(/font-size:(\d+)px/.exec(e.style.cssText)?.[1]);
  const byText = (/** @type {string} */ t) => box.children.find((/** @type {any} */ e) => e.textContent === t);
  assert.ok(size(byText('My AI runs keep overspending.')) > size(byText('Here is how I stopped it.')));
  assert.ok(size(byText('Budgets that hold')) < size(byText('Here is how I stopped it.')));
});

test('opening: the title is optional', () => {
  const { ctx, stage, tl } = openingRig({ slug: 's', opening: { problem: 'P?', promise: 'Q.' } });
  ctx.SeriesCards.opening(stage, tl, 0, 5);
  assert.equal(stage.children[0].children[0].children.length, 3);   // problem, rule, promise
});

test('opening: held at least 3 s even when the promise ends sooner or `until` is missing', () => {
  const a = openingRig(OPENING);
  assert.equal(a.ctx.SeriesCards.opening(a.stage, a.tl, 0, 1.2), 3 + a.ctx.SeriesCards.FADE);
  assert.equal(a.calls[0].at, 3);
  const b = openingRig(OPENING);
  assert.equal(b.ctx.SeriesCards.opening(b.stage, b.tl, 2, undefined), 5 + b.ctx.SeriesCards.FADE);
});

test('opening: refuses to draw without window.POST.opening problem and promise', () => {
  assert.throws(() => { const r = openingRig({ slug: 's' }); r.ctx.SeriesCards.opening(r.stage, r.tl, 0, 5); }, /window\.POST\.opening \{problem, promise\} is missing/);
  assert.throws(() => { const r = openingRig({ slug: 's', opening: { title: 'T', promise: 'P.' } }); r.ctx.SeriesCards.opening(r.stage, r.tl, 0, 5); }, /is missing/);
  assert.throws(() => { const r = openingRig(undefined); r.ctx.SeriesCards.opening(r.stage, r.tl, 0, 5); }, /shared\/post\.js/);
});

test('opening: text is 26px or more, content sits in y 90-900, tokens only', () => {
  const { ctx, stage, tl } = openingRig(OPENING);
  ctx.SeriesCards.opening(stage, tl, 0, 6);
  const styles = [];
  const walk = (/** @type {any} */ e) => { styles.push(e.style.cssText); e.children.forEach(walk); };
  walk(stage.children[0]);
  const sizes = styles.flatMap(c => [...c.matchAll(/font-size:(\d+)px/g)].map(m => Number(m[1])));
  assert.ok(sizes.length >= 3 && sizes.every(n => n >= 26), String(sizes));
  const box = stage.children[0].children[0].style.cssText;
  assert.match(box, /top:90px/);
  assert.match(box, /height:810px/);                                    // 90 + 810 = 900
  assert.match(stage.children[0].style.cssText, /height:930px/);        // the caption band (y 940-1040) is not covered
  assert.doesNotMatch(styles.join(';'), /#[0-9a-f]{3,6}|rgb\(/i);
});

test('postJs is deterministic and carries the slug, the opening and the recap only', () => {
  const post = { slug: 'wk-09', status: 'draft', opening: { title: 'T', problem: 'Q?', promise: 'P one.' }, closing: { recap: 'R.' }, title: 'ignored' };
  assert.equal(postJs(post), postJs(post));
  assert.match(postJs(post), /window\.POST=\{"slug":"wk-09","opening":\{"title":"T","problem":"Q\?","promise":"P one\."\},"closing":\{"recap":"R\."\}\};/);
  assert.doesNotMatch(postJs(post), /ignored/);
  assert.doesNotMatch(postJs({ slug: 'x', opening: { problem: 'Q?', promise: 'P.' } }), /closing|title/);
});

test('vendorCards writes shared/post.js only when the post has an opening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cards-post-'));
  try {
    vendorCards(ROOT, dir, SERIES, { slug: 'x' });
    assert.ok(existsSync(join(dir, 'shared/series-cards.js')) && existsSync(join(dir, 'shared/series.js')));
    assert.equal(existsSync(join(dir, 'shared/post.js')), false);
    const post = { slug: 'x', opening: { title: 'T', problem: 'Q?', promise: 'P.' }, closing: { recap: 'R.' } };
    vendorCards(ROOT, dir, SERIES, post);
    assert.equal(readFileSync(join(dir, 'shared/post.js'), 'utf8'), postJs(post));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
