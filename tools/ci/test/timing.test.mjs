// @ts-check
// Purpose: unit tests for the timing-generated check (R14).
// Usage: node --test tools/ci/test/*.test.mjs
// Output: node:test results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { timingStatus } from '../checks/timing-generated.mjs';

test('a generator in scripts/ that writes timing through a constant is found', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tim-'));
  mkdirSync(join(dir, 'shared')); mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'shared', 'timing.js'), 'window.HF_BEATS={}');
  writeFileSync(join(dir, 'scripts', 'build-timing.mjs'), "const TIMING_JS_PATH='shared/timing.js'; fs.writeFileSync(TIMING_JS_PATH, x)");
  assert.ok(timingStatus(dir).generator);
});

test('a timing file with no generator beside it is reported', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tim-'));
  writeFileSync(join(dir, 'timing.js'), 'window.HF_BEATS={}');
  writeFileSync(join(dir, 'helper.mjs'), 'console.log(1)');
  const s = timingStatus(dir);
  assert.equal(s.timing, 'timing.js');
  assert.equal(s.generator, null);
});
