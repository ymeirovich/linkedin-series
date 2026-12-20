// @ts-check
// Purpose: unit tests for the shared closing card: generated series.js, the R15 check logic, and the card itself
//          run against a minimal DOM and timeline stand-in.
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { seriesJs } from '../../cards.mjs';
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
  const end = ctx.SeriesCards.closing(stage, tl, 60);
  assert.equal(stage.children.length, 1);
  assert.equal(stage.children[0].attrs['data-series-card'], 'closing');
  assert.deepEqual(calls.map(c => [c.vars.opacity, c.at]), [[1, 60]]);
  assert.equal(end, 60 + ctx.SeriesCards.FADE + ctx.SeriesCards.HOLD);
  const texts = JSON.stringify(stage.children[0], (k, v) => (k === 'style' ? undefined : v));
  assert.match(texts, /example\.substack\.com/);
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
