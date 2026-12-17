#!/usr/bin/env node
/*
 * build-timing.mjs — the single source of truth for wk-02/shared/timing.js
 * and wk-02/TIMING-MANIFEST.md. Never hand-edit either output file.
 *
 * Two modes:
 *   --mode=provisional  (default while no SRT exists)
 *     Derives every beat from the FOCA design brief's Avatar Script word
 *     counts at ~150 wpm (0.4s/word), cumulative across all five scenes.
 *     Marks every beat source: 'provisional' and sets meta.provisional = true.
 *
 *   --mode=derived   (what `npm run retime` runs)
 *     Requires source/wk02_narration.srt. Re-resolves every beat from real
 *     SRT cue boundaries using the same settle rule as Week 1:
 *       - trigger phrase is a full cue's text or its trailing clause
 *         -> beat settles at that cue's END.
 *       - phrase is a non-trailing clause, or the cue carries more than one
 *         beat -> interpolate within the cue by the character offset of the
 *         phrase's end, scaled onto the cue's duration (proportional, never
 *         an even split by beat count).
 *       - phrase can't be located in its scene's cue range -> beat stays
 *         provisional, marked UNRESOLVED, reported. Never invent a number.
 *     Scene-to-cue-range boundaries are found by proportional word-position
 *     alignment between drafts/wk-02/foca-narration-import.md (the exact
 *     text sent to Synthesia, in scene order) and the SRT's own word
 *     stream — see resolveSceneCueRanges() below.
 *     Sets meta.provisional = false (unless any beat is UNRESOLVED, in which
 *     case that beat alone stays provisional/UNRESOLVED and meta.provisional
 *     stays true, since the build is not fully derived yet).
 *
 * Nothing else rebuilds when this runs: no scene file is touched.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WK02_ROOT = path.resolve(__dirname, '..');
const SRT_PATH = path.join(WK02_ROOT, 'source', 'wk02_narration.srt');
const NARRATION_IMPORT_PATH = path.resolve(
  WK02_ROOT,
  '..',
  '..',
  'drafts',
  'wk-02',
  'foca-narration-import.md'
);
const TIMING_JS_PATH = path.join(WK02_ROOT, 'shared', 'timing.js');
const MANIFEST_PATH = path.join(WK02_ROOT, 'TIMING-MANIFEST.md');

const WPM = 150;
const SEC_PER_WORD = 60 / WPM; // 0.4s/word

// ---------------------------------------------------------------------
// Ground-truth scene data: Avatar Script text (word-for-word from
// drafts/wk-02/foca-design-brief.md §4 per scene) and each scene's
// Animation Beat Sheet trigger phrases (§7), in beat order. The Avatar
// Script is ground truth over the Beat Sheet's paraphrase, per the
// project prompt's stop condition.
// ---------------------------------------------------------------------
const SCENES = [
  {
    id: 'scene1',
    avatarScript:
      "Say you find a mistake in a document. Do you fix the one you're looking at, or the one it came from? Most people fix the one they're looking at.",
    beats: [
      { id: 'b1', trigger: 'you find a mistake in a document' },
      { id: 'b2', trigger: "Do you fix the one you're looking at" },
      { id: 'b3', trigger: "fix the one they're looking at" },
    ],
  },
  {
    id: 'scene2',
    avatarScript:
      "The obvious move is to fix the one that's open. It's right there. The fix takes ten seconds. But the document underneath it is still wrong, and so is everything else it fed.",
    beats: [
      { id: 'b1', trigger: "fix the one that's open" },
      { id: 'b2', trigger: "It's right there" },
      { id: 'b3', trigger: 'The fix takes ten seconds' },
      { id: 'b4', trigger: 'everything else it fed' },
    ],
  },
  {
    id: 'scene3',
    avatarScript:
      'Every document comes from the same small set of references. Picture it as a tree. The reference is the root. Every brief, outline, and script is a leaf grown from that root. Fix the root, and every leaf grown from it follows.',
    beats: [
      { id: 'b1', trigger: 'the same small set of references' },
      { id: 'b2', trigger: 'Picture it as a tree' },
      { id: 'b3', trigger: 'The reference is the root' },
      { id: 'b4', trigger: 'a leaf grown from that root' },
      { id: 'b5', trigger: 'every leaf grown from it follows' },
    ],
  },
  {
    id: 'scene4',
    avatarScript:
      "Fix the reference once, and regenerate everything under it. Slower, the first time. After that, every leaf is correct because of how it was made — not because someone remembered to go check it by hand.",
    beats: [
      { id: 'b1', trigger: 'Fix the reference once' },
      { id: 'b2', trigger: 'regenerate everything under it' },
      { id: 'b3', trigger: 'Slower, the first time' },
      { id: 'b4', trigger: 'correct because of how it was made' },
      { id: 'b5', trigger: 'someone remembered to go check it by hand' },
    ],
  },
  {
    id: 'scene5',
    avatarScript:
      "The document you're staring at is rarely the mistake. It's one document upstream, and it's still there. I stopped fixing documents. I fix whatever generates them, every time.",
    beats: [
      { id: 'b1', trigger: 'rarely the mistake' },
      { id: 'b2', trigger: "one document upstream, and it's still there" },
      { id: 'b3', trigger: 'I stopped fixing documents' },
      { id: 'b4', trigger: 'every time' },
    ],
  },
];

function tokenize(text) {
  const tokens = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text))) {
    tokens.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

// ---------------------------------------------------------------------
// PROVISIONAL mode
// ---------------------------------------------------------------------
function buildProvisional() {
  let cumulativeWords = 0;
  const sceneResults = {};

  for (const scene of SCENES) {
    const tokens = tokenize(scene.avatarScript);
    const sceneWordTotal = tokens.length;
    const sceneStartWords = cumulativeWords;
    const startSeconds = +(sceneStartWords * SEC_PER_WORD).toFixed(3);

    const beats = {};
    for (const beat of scene.beats) {
      const idx = scene.avatarScript.indexOf(beat.trigger);
      if (idx === -1) {
        throw new Error(
          `[build-timing] trigger phrase not found in Avatar Script — scene ${scene.id} ${beat.id}: "${beat.trigger}"`
        );
      }
      const phraseEnd = idx + beat.trigger.length;
      let localWordCount = 0;
      for (const t of tokens) {
        if (t.start < phraseEnd) localWordCount++;
        else break;
      }
      const absWordCount = sceneStartWords + localWordCount;
      const abs = +(absWordCount * SEC_PER_WORD).toFixed(3);
      const rel = +(abs - startSeconds).toFixed(3);
      beats[beat.id] = {
        abs,
        rel,
        source: 'provisional',
        trigger: beat.trigger,
        method: '150wpm word-count estimate',
      };
    }

    cumulativeWords += sceneWordTotal;
    const endSeconds = +(cumulativeWords * SEC_PER_WORD).toFixed(3);

    sceneResults[scene.id] = { start: startSeconds, end: endSeconds, beats };
  }

  const totalDuration = +(cumulativeWords * SEC_PER_WORD).toFixed(3);

  return {
    meta: {
      provisional: true,
      generatedBy: 'scripts/build-timing.mjs --mode=provisional',
      note:
        'No source/wk02_narration.srt present. Every beat below is derived from ' +
        'Avatar Script word counts at 150 wpm (0.4s/word), cumulative across ' +
        'scenes — never hand-fitted. Run `npm run retime` once the Synthesia ' +
        'SRT lands in source/wk02_narration.srt.',
    },
    scenes: sceneResults,
    totalDuration,
  };
}

// ---------------------------------------------------------------------
// SRT parsing (used by DERIVED mode)
// ---------------------------------------------------------------------
function parseSrtTimestamp(ts) {
  const m = ts.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/);
  if (!m) throw new Error(`[build-timing] unparseable SRT timestamp: "${ts}"`);
  const [, hh, mm, ss, ms] = m;
  return +hh * 3600 + +mm * 60 + +ss + +ms / 1000;
}

function parseSrt(raw) {
  const blocks = raw
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim());
    if (lines.length < 2) continue;
    let li = 0;
    let index = null;
    if (/^\d+$/.test(lines[0])) {
      index = +lines[0];
      li = 1;
    }
    const timeLine = lines[li];
    const timeMatch = timeLine.match(
      /(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/
    );
    if (!timeMatch) continue;
    const start = parseSrtTimestamp(timeMatch[1]);
    const end = parseSrtTimestamp(timeMatch[2]);
    const text = lines.slice(li + 1).join(' ').trim();
    cues.push({ index: index ?? cues.length + 1, start, end, text });
  }
  return cues;
}

// ---------------------------------------------------------------------
// DERIVED mode
// ---------------------------------------------------------------------

// Splits foca-narration-import.md into its 5 scene-ordered blocks
// (blank-line separated paragraphs, per the project prompt: "Scene N here
// is Scene N in the brief").
function loadNarrationImportBlocks() {
  const raw = fs.readFileSync(NARRATION_IMPORT_PATH, 'utf8');
  const blocks = raw
    .split(/\n\s*\n/)
    .map((b) => b.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return blocks;
}

// Finds which contiguous range of SRT cues belongs to each scene by
// proportional word-position alignment: scene N's boundary is the same
// fraction of the way through the SRT's word stream as it is through the
// narration-import file's word stream. This tolerates minor Synthesia
// normalization (numerals, contractions) between the two texts without
// assuming they're byte-identical — it is a documented heuristic, not an
// invented timestamp; every beat's actual settle time still comes only
// from real cue boundaries once its scene range is found.
function resolveSceneCueRanges(cues) {
  const importBlocks = loadNarrationImportBlocks();
  if (importBlocks.length !== SCENES.length) {
    throw new Error(
      `[build-timing] foca-narration-import.md has ${importBlocks.length} blocks, ` +
        `expected ${SCENES.length} (one per scene). Halting — scene count must agree.`
    );
  }

  const importWordCounts = importBlocks.map((b) => tokenize(b).length);
  const totalImportWords = importWordCounts.reduce((a, b) => a + b, 0);

  // Flatten SRT into a word stream, each word tagged with its cue index.
  const srtWords = [];
  cues.forEach((cue, ci) => {
    tokenize(cue.text).forEach(() => srtWords.push(ci));
  });
  const totalSrtWords = srtWords.length;

  if (totalSrtWords === 0) {
    throw new Error('[build-timing] SRT contains no words — cannot align scenes.');
  }

  const ranges = [];
  let cumulativeImportWords = 0;
  let cueCursor = 0;
  for (let i = 0; i < SCENES.length; i++) {
    const startFraction = cumulativeImportWords / totalImportWords;
    cumulativeImportWords += importWordCounts[i];
    const endFraction = cumulativeImportWords / totalImportWords;

    const startWordIdx = Math.max(0, Math.round(startFraction * totalSrtWords));
    const endWordIdx = Math.min(totalSrtWords - 1, Math.round(endFraction * totalSrtWords) - 1);

    const startCue = srtWords[Math.min(startWordIdx, totalSrtWords - 1)];
    const endCue = srtWords[Math.max(endWordIdx, startCue)];

    const from = Math.max(cueCursor, startCue);
    const to = Math.max(from, endCue);
    ranges.push({ sceneId: SCENES[i].id, fromCue: from, toCue: to });
    cueCursor = to; // ranges may share a boundary cue; scenes never move backward
  }
  return ranges;
}

// Applies the Week-1 settle rule for one trigger phrase against the cues
// assigned to its scene. Returns {abs, source} or {unresolved: true}.
function resolveBeat(trigger, sceneCues) {
  for (const cue of sceneCues) {
    const idx = cue.text.toLowerCase().indexOf(trigger.toLowerCase());
    if (idx === -1) continue;

    const phraseEnd = idx + trigger.length;
    const cueTextTrimmed = cue.text.replace(/[.,!?—-]+$/, '').trim();
    const phraseIsTrailing =
      cueTextTrimmed.toLowerCase().endsWith(trigger.toLowerCase().replace(/[.,!?—-]+$/, ''));

    if (phraseIsTrailing) {
      return { abs: +cue.end.toFixed(3), source: `cue ${cue.index} end` };
    }

    const fraction = phraseEnd / cue.text.length;
    const abs = cue.start + fraction * (cue.end - cue.start);
    return { abs: +abs.toFixed(3), source: `interpolated within cue ${cue.index}` };
  }
  return { unresolved: true };
}

function buildDerived() {
  if (!fs.existsSync(SRT_PATH)) {
    return null; // caller reports "nothing to do"
  }
  const cues = parseSrt(fs.readFileSync(SRT_PATH, 'utf8'));
  if (cues.length === 0) {
    throw new Error(`[build-timing] ${SRT_PATH} exists but produced zero parsed cues.`);
  }

  const ranges = resolveSceneCueRanges(cues);
  const sceneResults = {};
  let anyUnresolved = 0;
  let resolvedCount = 0;

  for (let i = 0; i < SCENES.length; i++) {
    const scene = SCENES[i];
    const range = ranges[i];
    // fromCue/toCue are 0-based positions into the `cues` array (not the
    // SRT's own 1-based cue.index), so select by array slice.
    const sliceCues = cues.slice(range.fromCue, range.toCue + 1);

    const start = sliceCues.length ? +sliceCues[0].start.toFixed(3) : null;
    const beats = {};
    let sceneEnd = start;

    for (const beat of scene.beats) {
      const result = resolveBeat(beat.trigger, sliceCues);
      if (result.unresolved) {
        anyUnresolved++;
        beats[beat.id] = {
          abs: null,
          rel: null,
          source: 'UNRESOLVED',
          trigger: beat.trigger,
        };
        console.warn(
          `[retime] UNRESOLVED — ${scene.id} ${beat.id}: trigger phrase not found in its ` +
            `assigned SRT cue range: "${beat.trigger}"`
        );
        continue;
      }
      resolvedCount++;
      beats[beat.id] = {
        abs: result.abs,
        rel: null, // filled below once `start` is finalized
        source: result.source,
        trigger: beat.trigger,
      };
      if (result.abs > sceneEnd) sceneEnd = result.abs;
    }

    for (const beatId of Object.keys(beats)) {
      if (beats[beatId].abs != null) {
        beats[beatId].rel = +(beats[beatId].abs - start).toFixed(3);
      }
    }

    sceneResults[scene.id] = { start, end: +sceneEnd.toFixed(3), beats };
  }

  const totalDuration = Math.max(
    ...Object.values(sceneResults).map((s) => s.end).filter((v) => v != null)
  );

  return {
    meta: {
      provisional: anyUnresolved > 0,
      generatedBy: 'scripts/build-timing.mjs --mode=derived (npm run retime)',
      note:
        anyUnresolved > 0
          ? `${anyUnresolved} beat(s) could not be resolved from the SRT and remain ` +
            `provisional/UNRESOLVED — see console output and TIMING-MANIFEST.md.`
          : 'Every beat below is derived from source/wk02_narration.srt cue boundaries.',
    },
    scenes: sceneResults,
    totalDuration: +totalDuration.toFixed(3),
    stats: { resolvedCount, unresolvedCount: anyUnresolved },
  };
}

// ---------------------------------------------------------------------
// Output writers
// ---------------------------------------------------------------------
function renderTimingJs(model) {
  const lines = [];
  lines.push('/*');
  lines.push(' * HF_BEATS — GENERATED FILE. Do not hand-edit.');
  lines.push(' * Source: scripts/build-timing.mjs (' + model.meta.generatedBy + ')');
  lines.push(' * ' + model.meta.note.replace(/\n/g, '\n * '));
  lines.push(' */');
  lines.push('(function (global) {');
  lines.push('  var HF_BEATS = {');
  lines.push('    meta: ' + JSON.stringify(model.meta, null, 2).replace(/\n/g, '\n    ') + ',');
  lines.push('    scenes: {');
  for (const scene of SCENES) {
    const s = model.scenes[scene.id];
    lines.push(`      ${scene.id}: {`);
    lines.push(`        start: ${s.start},`);
    lines.push(`        end: ${s.end},`);
    lines.push('        beats: {');
    for (const beat of scene.beats) {
      const b = s.beats[beat.id];
      lines.push(`          ${beat.id}: ${JSON.stringify(b)},`);
    }
    lines.push('        },');
    lines.push('      },');
  }
  lines.push('    },');
  lines.push(`    totalDuration: ${model.totalDuration},`);
  lines.push('  };');
  lines.push('');
  lines.push('  if (typeof module !== "undefined" && module.exports) {');
  lines.push('    module.exports = HF_BEATS;');
  lines.push('  }');
  lines.push('  if (global) {');
  lines.push('    global.HF_BEATS = HF_BEATS;');
  lines.push('  }');
  lines.push(
    '})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));'
  );
  lines.push('');
  return lines.join('\n');
}

function renderManifest(model, mode) {
  const lines = [];
  lines.push('# Timing Manifest — Week 2: "Fix the root, not the leaf"');
  lines.push('');
  lines.push('GENERATED FILE — do not hand-edit. Produced by `scripts/build-timing.mjs`.');
  lines.push('');
  if (model.meta.provisional) {
    lines.push(
      '**Status: PROVISIONAL.** ' +
        (mode === 'provisional'
          ? 'No `source/wk02_narration.srt` exists yet. Every timestamp below is ' +
            'estimated from Avatar Script word counts at 150 wpm (0.4s/word), ' +
            'cumulative across scenes — never hand-fitted. Run `npm run retime` once ' +
            'the Synthesia SRT lands.'
          : model.meta.note)
    );
  } else {
    lines.push(
      '**Status: DERIVED.** Every timestamp below comes from `source/wk02_narration.srt` ' +
        'cue boundaries — never estimated.'
    );
  }
  lines.push('');
  lines.push(`Total runtime: **${model.totalDuration}s**.`);
  lines.push('');

  let resolved = 0;
  let provisional = 0;
  let unresolved = 0;

  for (const scene of SCENES) {
    const s = model.scenes[scene.id];
    lines.push(`## ${scene.id} (${s.start}s–${s.end}s)`);
    lines.push('');
    lines.push('| Beat | Trigger phrase | Timestamp (s) | Source |');
    lines.push('|---|---|---|---|');
    for (const beat of scene.beats) {
      const b = s.beats[beat.id];
      const ts = b.abs == null ? '—' : b.abs;
      lines.push(`| ${beat.id} | "${b.trigger}" | ${ts} | ${b.source} |`);
      if (b.source === 'provisional') provisional++;
      else if (b.source === 'UNRESOLVED') unresolved++;
      else resolved++;
    }
    lines.push('');
  }

  lines.push('## Coverage');
  lines.push('');
  lines.push(`- ${resolved} beat(s) resolved from real cue boundaries.`);
  lines.push(`- ${provisional} beat(s) still provisional (150wpm estimate).`);
  lines.push(`- ${unresolved} beat(s) UNRESOLVED (trigger phrase not found in its scene's cue range).`);
  lines.push('');
  lines.push('## Build notes (fixed — apply regardless of provisional/derived mode)');
  lines.push('');
  lines.push(
    '- **Scene 2, which leaf is "the one that\'s open":** the Beat Sheet names no ' +
      'specific leaf. This build uses the leftmost leaf (`leaf 1`) for Beats 2–3\'s ' +
      'single false fix; the root and the other two leaves (`leaf 2`, `leaf 3`) carry ' +
      'Beat 4\'s unresolved `--yz-break` pulse. An arbitrary but consistent choice, ' +
      'not a timing derivation.'
  );
  lines.push(
    '- **Scene 4 Token Spec vs. Beat Sheet on when `--yz-break` clears:** the Token ' +
      'Spec line "No `--yz-break` remaining after beat 1" reads literally as ' +
      'contradicting the Beat Sheet\'s own staging, where Beat 1 patches only the ' +
      'root and Beats 2–3 patch the three leaves in sequence. This build follows the ' +
      'Beat Sheet (ground truth per the project prompt) and reads the Token Spec line ' +
      'as "no break remains once the propagation finishes" rather than "immediately ' +
      'after beat 1." Flagged here rather than silently resolved.'
  );
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  const modeArg = args.find((a) => a.startsWith('--mode='));
  const mode = modeArg ? modeArg.split('=')[1] : 'provisional';

  if (mode === 'provisional') {
    const model = buildProvisional();
    fs.writeFileSync(TIMING_JS_PATH, renderTimingJs(model));
    fs.writeFileSync(MANIFEST_PATH, renderManifest(model, 'provisional'));
    console.log(
      `[build-timing] PROVISIONAL timing.js + TIMING-MANIFEST.md written. ` +
        `Total duration: ${model.totalDuration}s across ${SCENES.length} scenes.`
    );
    return;
  }

  if (mode === 'derived') {
    const model = buildDerived();
    if (model === null) {
      console.log(
        `[retime] No SRT found at ${path.relative(WK02_ROOT, SRT_PATH)} — nothing to do. ` +
          `The build stays provisional.`
      );
      return;
    }

    // Diff report against the timing.js currently on disk (previous state).
    let previous = null;
    try {
      const prevSrc = fs.readFileSync(TIMING_JS_PATH, 'utf8');
      const sandbox = { module: { exports: {} } };
      // eslint-disable-next-line no-new-func
      new Function('module', 'window', 'global', prevSrc)(sandbox.module, undefined, undefined);
      previous = sandbox.module.exports;
    } catch (e) {
      console.warn('[retime] could not read previous timing.js for diff report:', e.message);
    }

    console.log('[retime] --- what moved ---');
    for (const scene of SCENES) {
      const before = previous?.scenes?.[scene.id]?.beats;
      const after = model.scenes[scene.id].beats;
      for (const beat of scene.beats) {
        const b = before?.[beat.id];
        const a = after[beat.id];
        const beforeAbs = b?.abs;
        const afterAbs = a.abs;
        if (beforeAbs == null || afterAbs == null) {
          console.log(`  ${scene.id}.${beat.id}: ${beforeAbs ?? '—'} -> ${afterAbs ?? 'UNRESOLVED'}`);
        } else {
          const delta = +(afterAbs - beforeAbs).toFixed(3);
          const sign = delta >= 0 ? '+' : '';
          console.log(`  ${scene.id}.${beat.id}: ${beforeAbs}s -> ${afterAbs}s (${sign}${delta}s)`);
        }
      }
    }
    if (previous?.totalDuration != null) {
      const delta = +(model.totalDuration - previous.totalDuration).toFixed(3);
      const sign = delta >= 0 ? '+' : '';
      console.log(
        `[retime] total duration: ${previous.totalDuration}s -> ${model.totalDuration}s (${sign}${delta}s)`
      );
    }

    fs.writeFileSync(TIMING_JS_PATH, renderTimingJs(model));
    fs.writeFileSync(MANIFEST_PATH, renderManifest(model, 'derived'));
    console.log(
      `[retime] timing.js + TIMING-MANIFEST.md rewritten. ` +
        `${model.stats.resolvedCount} resolved, ${model.stats.unresolvedCount} UNRESOLVED. ` +
        `Watermark ${model.meta.provisional ? 'STAYS' : 'drops'} (meta.provisional = ${model.meta.provisional}). ` +
        `No scene file touched.`
    );
    return;
  }

  console.error(`[build-timing] unknown --mode="${mode}" (expected provisional|derived)`);
  process.exit(1);
}

main();
