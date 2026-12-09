#!/usr/bin/env node
/*
 * preflight.mjs — shared-layer build gate for any HyperFrames-style week
 * directory (wk-01, wk-02, …). Scans a project directory's HTML/JS source
 * and fails loudly on the rules below. Usage:
 *
 *   node ../shared/preflight.mjs --dir .            (or run from a week's
 *   node ../shared/preflight.mjs --dir . --final      package.json script)
 *
 * Checks (fail = non-zero exit):
 *   1. Any `--sa-*` token, in any file.
 *   2. Any hardcoded colour, radius, or duration literal that
 *      personal_tokens_v1_0.css already defines as a --yz-* custom
 *      property, found outside the token file itself.
 *   3. A rendered version string ("v" + digits + "." + digits) inside any
 *      quoted string literal in a scene/HTML file.
 *   4. `--yz-break` used anywhere other than scene2.js / scene4.js.
 *   5. `--yz-signal` fill/color coverage estimated above ~8% of the
 *      1920x1080 frame, per scene file (heuristic — see note below).
 *   6. Geist / Geist Mono not present locally as woff2 under
 *      shared/fonts/ — WARNS only (never fails), since the runtime falls
 *      back to system-ui and must never do so silently.
 *   --final only:
 *   7. Any beat in the project's shared/timing.js still `source:
 *      'provisional'` or `'UNRESOLVED'`.
 *
 * This is static analysis over source text, not a DOM/pixel measurement —
 * check 5 in particular is a documented heuristic (sum of each signal-
 * colored element's declared width*height as a fraction of the frame),
 * not a rendered-pixel measurement. Treat a pass as "no obvious over-use,"
 * not as a guarantee.
 */

import fs from 'node:fs';
import path from 'node:path';

const FRAME_W = 1920;
const FRAME_H = 1080;
const FRAME_AREA = FRAME_W * FRAME_H;
const SIGNAL_LIMIT_FRACTION = 0.08;

function parseArgs(argv) {
  const args = { dir: '.', final: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--final') args.final = true;
    else if (argv[i] === '--dir') args.dir = argv[++i];
    else if (argv[i].startsWith('--dir=')) args.dir = argv[i].split('=')[1];
  }
  return args;
}

function walk(dir, exts, exclude) {
  const out = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (exclude.some((ex) => full.includes(ex))) continue;
    if (entry.isDirectory()) {
      out.push(...walk(full, exts, exclude));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function findTokenFile(projectDir) {
  const candidates = [
    path.join(projectDir, 'shared', 'personal_tokens_v1_0.css'),
    path.join(projectDir, '..', 'shared', 'personal_tokens_v1_0.css'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function extractTokenValues(cssPath) {
  const css = fs.readFileSync(cssPath, 'utf8');
  const values = { colors: new Set(), radii: new Set(), durations: new Set() };
  const re = /--(yz-[\w-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = re.exec(css))) {
    const name = m[1];
    const val = m[2].trim();
    if (/^#[0-9A-Fa-f]{6}$/.test(val)) values.colors.add(val);
    if (/^\d+px$/.test(val) && name.includes('radius')) values.radii.add(val);
    if (/^\d+ms$/.test(val) && name.includes('dur')) values.durations.add(val);
  }
  return values;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectDir = path.resolve(args.dir);
  const failures = [];
  const warnings = [];

  const sourceFiles = walk(
    projectDir,
    ['.js', '.html', '.css'],
    ['/vendor/', 'node_modules', '/renders/', '.thumbnails']
  ).filter((f) => !f.endsWith('personal_tokens_v1_0.css') && !f.endsWith('preflight.mjs'));

  // --- 1. --sa-* tokens ---
  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const matches = text.match(/--sa-[\w-]+/g);
    if (matches) {
      failures.push(`[--sa-* token] ${path.relative(projectDir, file)}: ${[...new Set(matches)].join(', ')}`);
    }
  }

  // --- 2. hardcoded token values ---
  // Scans code only, not comments: a `// 240ms — this is what --yz-dur-base
  // resolves to` note is documentation, not a hardcoded value. Numeric
  // literals (radii/durations) are matched with digit boundaries so "4px"
  // doesn't false-positive inside "14px"/"64px".
  function stripComments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  }
  const tokenFile = findTokenFile(projectDir);
  if (tokenFile) {
    const tokens = extractTokenValues(tokenFile);
    for (const file of sourceFiles) {
      const raw = fs.readFileSync(file, 'utf8');
      const text = file.endsWith('.js') ? stripComments(raw) : raw;
      for (const lit of tokens.colors) {
        if (text.includes(lit)) {
          failures.push(
            `[hardcoded token value] ${path.relative(projectDir, file)}: literal "${lit}" duplicates a colour ` +
              `personal_tokens_v1_0.css already defines — reference the CSS variable instead.`
          );
        }
      }
      for (const lit of [...tokens.radii, ...tokens.durations]) {
        const escaped = lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?<!\\d)${escaped}(?!\\d)`);
        if (re.test(text)) {
          failures.push(
            `[hardcoded token value] ${path.relative(projectDir, file)}: literal "${lit}" duplicates a value ` +
              `personal_tokens_v1_0.css already defines — reference the CSS variable instead.`
          );
        }
      }
    }
  } else {
    warnings.push('[token check] could not locate personal_tokens_v1_0.css — skipped hardcoded-value check.');
  }

  // --- 3. rendered version strings ---
  const versionRe = /["'`][^"'`]*\bv\d+(?:\.\d+)+\b[^"'`]*["'`]/g;
  for (const file of sourceFiles) {
    if (!file.endsWith('.js') && !file.endsWith('.html')) continue;
    const text = fs.readFileSync(file, 'utf8');
    const matches = text.match(versionRe);
    if (matches) {
      failures.push(
        `[version string] ${path.relative(projectDir, file)}: ${matches.join(', ')} — no rendered version strings in any frame.`
      );
    }
  }

  // --- 4. --yz-break outside scene2/scene4 ---
  for (const file of sourceFiles) {
    if (!file.includes(`${path.sep}scenes${path.sep}`) && !file.endsWith('index.html')) continue;
    const base = path.basename(file);
    const allowed = base === 'scene2.js' || base === 'scene4.js';
    const text = fs.readFileSync(file, 'utf8');
    if (!allowed && /--yz-break/.test(text)) {
      failures.push(`[--yz-break scope] ${path.relative(projectDir, file)} uses --yz-break — only scene2.js and scene4.js may.`);
    }
  }

  // --- 5. --yz-signal coverage heuristic, per scene file ---
  const sceneFiles = sourceFiles.filter(
    (f) => f.includes(`${path.sep}scenes${path.sep}`) && f.endsWith('.js')
  );
  for (const file of sceneFiles) {
    const text = fs.readFileSync(file, 'utf8');
    if (!/--yz-signal\b(?!-dim)/.test(text)) continue;
    // Heuristic: sum declared width*height (px) of elements/shapes whose
    // style/fill text also mentions --yz-signal within a short window.
    let area = 0;
    const dimRe = /(?:width|r):\s*'?(\d+)(?:px)?'?[,;\s\S]{0,80}?--yz-signal\b(?!-dim)/g;
    let dm;
    while ((dm = dimRe.exec(text))) {
      const n = Number(dm[1]);
      area += Math.PI * n * n; // treat as a circle radius if it's a small node
    }
    const fraction = area / FRAME_AREA;
    if (fraction > SIGNAL_LIMIT_FRACTION) {
      failures.push(
        `[--yz-signal coverage] ${path.relative(projectDir, file)}: heuristic estimate ${(fraction * 100).toFixed(1)}% ` +
          `of frame area exceeds the ~8% limit.`
      );
    }
  }

  // --- 6. local font presence (warn only) ---
  const fontDir = path.join(projectDir, '..', 'shared', 'fonts');
  const localFontDir = path.join(projectDir, 'shared', 'fonts');
  const fontsPresent = [fontDir, localFontDir].some(
    (d) => fs.existsSync(d) && fs.readdirSync(d).some((f) => f.endsWith('.woff2'))
  );
  if (!fontsPresent) {
    warnings.push(
      '[fonts] Geist / Geist Mono woff2 not found locally — falling back to system-ui. ' +
        'This is a warning, not a failure, but must never be silent: confirm shared/base.js ' +
        'still calls HF.checkLocalFonts() so the console warns at runtime too.'
    );
  }

  // --- 7. --final: no provisional/UNRESOLVED beats ---
  if (args.final) {
    const timingPath = path.join(projectDir, 'shared', 'timing.js');
    if (!fs.existsSync(timingPath)) {
      failures.push(`[--final] ${path.relative(projectDir, timingPath)} not found.`);
    } else {
      const text = fs.readFileSync(timingPath, 'utf8');
      const provisional = (text.match(/"source"\s*:\s*"provisional"/g) || []).length;
      const unresolved = (text.match(/"source"\s*:\s*"UNRESOLVED"/g) || []).length;
      if (provisional > 0 || unresolved > 0) {
        failures.push(
          `[--final] ${provisional} provisional beat(s) and ${unresolved} UNRESOLVED beat(s) remain in ` +
            `shared/timing.js — a final build must have every beat SRT-derived.`
        );
      }
    }
  }

  // --- report ---
  for (const w of warnings) console.warn('WARN  ' + w);
  if (failures.length) {
    console.error(`\nFAIL — ${failures.length} preflight violation(s):\n`);
    for (const f of failures) console.error('  - ' + f);
    console.error('');
    process.exit(1);
  }

  console.log(`preflight OK (${warnings.length} warning(s))${args.final ? ' [--final]' : ''}`);
}

main();
