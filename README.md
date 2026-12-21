# LinkedIn series

Weekly posts: a LinkedIn post that points to a Substack article (https://ymeirovich.substack.com), with a short animated video.
This public repo holds the production checks and the published posts. Drafts, evidence and the redaction list stay private.

## Public and private
| Public (this repo) | Private (`private/`, git-ignored here, its own local repo) |
|---|---|
| `tools/`, `rules.yaml`, `rubrics/`, `templates/decision-card.md`, `brand/` | `private/drafts/`, `private/animation/` (unpublished) |
| `published/<slug>/`, `animation/<slug>/` for published posts | `private/evidence/`, `private/source-research/` |
| `config/posts.json` (published posts) | `private/posts.json` (drafts), `private/redaction.json` (the list of names and identifiers that must never appear) |

Publishing a post = move its folders from `private/` to `published/` and `animation/`, move its entry to `config/posts.json`, commit.

The leak check (`npm run leak`) scans every tracked file against the private redaction list:
- locally before every commit (`pre-commit`) and push (`pre-push`), reading `private/redaction.json`;
- in GitHub Actions, reading the repository secret `REDACTION_PATTERNS_JSON` (the contents of `private/redaction.json`).
Without patterns it refuses to pass, so the safety net can't switch itself off.

## Checks
```
npm ci            # once
npm test          # unit tests for the checks
npm run leak      # nothing on the redaction list is tracked
npm run ci        # every rule has a home; every post checked; report in reports/ci-report.md
```
`rules.yaml` has one entry per recurring decision **theme**, each with a home: a script check, a render check, a judged
rubric or a decision card. CI fails when a rule has no working home, or a `ready`, `scheduled` or `published` post has a HIGH
finding. Drafts are reported, not blocked. A published post may be waived in `config/waivers.json` (slug, reason, review date);
after the date the gate is back on. Formats and artifact kinds live in `config/formats/*.json` and `config/artifact-kinds.json`:
a new format = one spec file (+ a kind entry for a new output) + its rules, no code change; `format.test.mjs` proves it.

**Rule schema.** Every rule carries `condition`, `action`, `owner`, `review_by` and `version` besides its theme, home and
sources; `fixtures` (`{pass, fail}`) is required for script and render rules. The contract is `config/rule.schema.json`; `validateRules` in
`tools/ci/lib.mjs` enforces it and a test keeps the two in step. A past `review_by` is listed as MED, not blocked.

**Rule fixtures.** Each script or render rule carries `fixtures: {pass, fail}`: two directories (paths from the repo
root, e.g. `tools/ci/fixtures/R03/pass`) laid out like a post folder, with `linkedin-teaser.md`, `substack-post.md`,
`narration-script.md`, a composition in `animation/` and a render record at `animation/render-record.json` as the rule
needs. An optional `fixture.json` sets `format`, `evidence` (paths inside the fixture), `env` (variables set only while
the check runs) and `expect` (a substring; required in every fail fixture). A **pass** fixture must produce no findings;
a **fail** fixture must produce a finding at the rule's level whose message contains `expect`, so it fails for the
intended reason. `npm run ci` runs them after the rule check (`node tools/ci/fixtures.mjs` runs only them); a misbehaving
fixture fails the run. Fixtures are required for script and render rules; `npm run fixtures` regenerates them from `tools/ci/build-fixtures.mjs`. Adding a script rule = its check + a `SPECS` entry there + the `fixtures:` line.

Word lists for `tools/slop-lint.mjs` (R01) are data in `config/lexicons/slop.yaml`: `banned`, `abstract`, `failure_markers`, `protected_names`, and flag-only LOW `pack_words`/`pack_structures` with `exceptions`.
slop-lint skips quotes, inline code and links; the pack entries are credited in `NOTICE`.

After rendering a video: `node tools/ci/render-record.mjs --post <slug> --video <path.mp4>` and commit the record.
A post may set `video_max_sec` (up to 150, `VIDEO_MAX_SEC_CEILING` in `tools/ci/lib.mjs`) to let its video run longer than R17's 120 s default.
After a model judges a rubric: `node tools/ci/judge-record.mjs --post <slug> --rule R19 --pass true --model <name> --note "..."`.

## Results
A post record also carries `post_type` (`proof`, `opinion`, `teach`, `story`; a label), `link_placement` (`post-end`,
`first-comment`, `none`), `opener` (an id from `config/catalogues/openers.yaml`, or null), `published_at` and `post_url`; the allowed values live in
`config/series.json`; the eight openers (template, best-for, trap) are in `config/catalogues/openers.yaml`, and an unknown id fails `npm run ci`.
Each draft offers three openers at the review (a drafting-step instruction, not code). A published post must have `published_at`, `post_url` and `link_placement`, or `npm run ci` fails.
Metrics are defined in `config/metrics.json`: adding a metric is one entry, no code change (`tools/metrics/metrics.mjs`).
A missing count gives `null` with a reason (`missing_reference`, `invalid_input`), never a guess. The export is LinkedIn's single-post
export, one file per post, downloaded in one sitting per four posts into `private/metrics/inbox/` (git-ignored);
`node tools/metrics/import-analytics.mjs <file> --write` reads it. Demographics are never read. Export layouts live in
`config/analytics-exports.json`.

## Narration
`npm run narrate -- <composition dir>` builds a post's `narration.wav`, `timing.js` and `data-duration` from `<dir>/narration/sentences.json`: local TTS per sentence (cached, so a rerun makes no TTS call), one measured clock, captions, loudness −16 LUFS.
It then measures the result (LUFS, true peak, silences inside the speech) and prints one `NARRATION PASS|FAIL` line; exit 0 pass, 1 fail, 2 error. `--measure-only` measures an existing `narration.wav`.
Defaults are in `config/narration.json`; a post's `sentences.json` overrides any of them. A sentence may list `beats: [phrase]` to get a beat at the end of each phrase.
The narration clip's `data-duration` is the narration total; the root's adds the closing card (`closingCard` in `config/series.json`) when the page calls `SeriesCards.closing`.
CI rule R14 accepts a `timing.js` that starts with the tool's `// GENERATED by tools/narration/narrate.mjs` line when `narration/sentences.json` exists beside it.
`npm run video -- --post <slug>` runs narrate, cards, figures, check, render and record in order and prints one `VIDEO PASS|FAIL` line; exit 0 pass, 1 a step failed, 2 error.
A step whose inputs are unchanged is skipped (`--force` reruns); `--from <step>`, `--only <step>` and `--dry-run` (prints each command, writes nothing) are the other flags. It writes `video-run.json` beside the composition.
`record` also re-runs when the composition changed; every child runs with `HYPERFRAMES_NO_WARM_CHECK=1`; a child killed by a signal within 5 s of starting is retried once (`retried` in `video-run.json`).

### Review before render: text, audio, emphasis (no model session)
1. `npm run sentences -- --post <slug>` builds `<animation>/narration/sentences.json` from the post's `narration-script.md`: scenes are `**Scene N**` blocks (else blank-line paragraphs), one sentence per entry. The first sentences are `opening.problem` then `opening.promise` (scene `opening`), the last is `closing.recap` (scene `closing`). A sentence whose text is unchanged keeps its id, `say`, `beats` and `stress`. `--check` reports drift and writes nothing (exit 1 on drift).
2. `npm run narrate -- <composition dir>` makes the clips and `narration.wav`.
3. `npm run review -- --post <slug>` writes `narration-review.md` and `narration-review.html` into the post's folder: per scene each sentence's id, start, length, text, `say`, `stress` and a player for its clip, plus one for the whole `narration.wav`. The HTML opens from disk. Read the text and listen before composing or rendering.
Emphasis: a sentence may list `stress: [word, …]`. That sentence is synthesized from the engine's own phonemes with the primary stress mark (ˈ) on each listed word's stressed syllable (a secondary mark is raised, a word with none gets one before its first vowel); the other words keep their marks, and the voice and speed are the same. The clip is cached by text plus stress. The sentence is phonemized in pieces around the listed word, so the words at a cut can lose the flow of the whole sentence; listen to the clip.

### Problem, then solution
A post with an animation has `opening: { title?, problem, promise }` (problem up to 12 words, promise up to 20) and `closing: { recap }` (up to 30 words) in its entry. `node tools/cards.mjs --post <slug>` writes both into `shared/post.js`.
The opening card shows the problem (large) and the promise from frame 0 and both are spoken first. The closing card starts at the recap sentence, shows the recap, "For more information, visit my Substack." and the address, and the recap is spoken last. CI rule R34 enforces both ends.
HyperFrames is pinned once in `config/video.json` (`npx -y hyperframes@<pin>`), used by narrate and render; a post listed under `renderers` as `custom` renders through its own `render.mjs` plus one ffmpeg encode.
A `hyperframes` post renders only after `hyperframes check --json --at-transitions --budget 8m` passes on the composition as it is now (`hyperframes-check.json`: exit 0 and `ok: true`); otherwise `VIDEO FAIL <slug> at render`, exit 1, also for `--only render`. `custom` posts have no check.

## Readiness
A process starts from answers, not code. Setup questions are slots (`config/readiness/core.yaml`, plus `modules/<name>.yaml`); a
`pack.answers.yaml` must meet four thresholds, all decided by script: present, valid, sufficient, consistent. Run
`npm run ready -- <answers.yaml>`: exit 0 PASS, 1 FAIL, 2 error (an error is never a pass); the report lists each problem and what to
ask instead. A new slot or module is config only, using the existing validators. LinkedIn's own answers come in SER-R2.
`next` and `frontier` give the next question, or every question askable now (`depends_on`, must before should); `init`, `answer` and
`waive` write `pack.answers.yaml` only after the script accepts the value; `regen --check|--write` regenerates a config key from a slot's
`writes`; `coverage` lists config keys no slot writes. Folders in `config/readiness/pack.json` `private_roots` are checked only where
they exist, noted as not checked on GitHub, and never printed.
LinkedIn's answers live in `pack.answers.yaml`, written with `answer` and `waive` only; a waiver on a slot others depend on is refused.
CI requires PASS, a clean `regen --check` and a clean `coverage --strict`; a changed answer fails CI until `regen --write` brings the config along.
`unwaive <slot>` removes a waiver (then `answer`). The interview skill, `/readiness-interview <pack root> [rulings files…]`, asks the open
questions in rounds and ends on PASS; the operator invokes it, never a batch run. Answers are recorded only through the CLI, with the operator's words.
Module settings no question asks are listed in `config/readiness/pack.json` under `not_asked`, each with a reason.

## Engine boundary
`config/engine-boundary.json` names every tool file as `engine` (reads no series concept), `shared_check` (a check any pack could reuse through config) or `pack` (encodes LinkedIn, Substack or this series' content rules).
Engine files import only node built-ins, `yaml` and engine files; shared checks may also import shared checks. `tools/ci/test/engine-boundary.test.mjs` enforces it.
New code goes in `pack` unless it reads no series concept. Moving a file into the engine is a deliberate act with a card.
The LinkedIn assumptions the engine already holds are `known_couplings`, matched by file, term and count: a new one fails the test, and so does a removal not written into the list.
The list shrinks in the engine-assumptions run after batch 1.

## When you rule on something
Log the touch in `hitl_log.tsv`. If the same question could come up again, add or extend a theme in `rules.yaml` with
its check in the same commit. A ruling without a check is not finished.

## Git
Branch per post or change (`post/wk-06`, `fix/closing-card`), pull request, CI passes, merge.
Hooks in `.githooks/` (enable once per clone: `git config core.hooksPath .githooks`): credential scan and 1 MiB cap,
leak check, 72-character subject, and the leak check plus tests before every push.
CI rules R27 (no invisible characters; `npm run fix:invisible -- <file>` removes them, the one automatic text fix) and R28 (the post's first line is ≤ 140 characters and has a number).
CI rule R29 flags a post paragraph over 5 sentences or 282 characters (the largest in wk-01 and wk-02; limits in `config/series.json`).
CI rule R30 flags an en dash or spaced hyphen used as a dash, and a line that mixes straight and curly apostrophes (flag only, never rewritten).
CI rule R31 fails a quote of 4+ words not word for word in the evidence; R32 fails a narration-tool timing without a passing `narration.measure.json` (hash-checked where `narration.wav` is).
