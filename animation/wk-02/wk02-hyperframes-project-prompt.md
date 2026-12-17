MODEL: Sonnet (spec-conformant build and mechanical re-timing, not creative work)
MODE: EXECUTE — build, don't ask
OUTPUT: Week 2's HyperFrames composition, built on a shared project layer extracted from
        the Week 1 build. Timing is derived, never hand-fitted.
ROOT: /Users/yitzchak.meirovich/Documents/LinkedIn Series/animation

CONTEXT — read before building, in this order
  wk-01/ ...................................... the Week 1 build. It is rendered and
                                                shipped. It defines the conventions you
                                                will follow. Read `shared/base.js`,
                                                `shared/timing.js`, `scenes/scene1.js`
                                                and `TIMING-MANIFEST.md` before writing
                                                anything. DO NOT MODIFY IT.
  ../drafts/wk-02/foca-design-brief.md ........ the 5 scenes to build: Visual Direction,
                                                Avatar Script, Animation Beat Sheet and
                                                Token Spec per scene. Build these, nothing else.
  ../drafts/wk-02/foca-narration-import.md .... narration blocks in scene order. Scene N
                                                here is Scene N in the brief.
  ../brand/personal_tokens_v1_0.css ........... --yz-* tokens only. No --sa-* tokens
                                                anywhere, in code or rendered text.

WHY THIS IS A PROJECT AND NOT A ONE-OFF

This series ships weekly. Week 1 already established the layout: `shared/` (base.css,
base.js, timing.js, a copy of the token file), `scenes/sceneN.js` exposing
`HF.scenes.sceneN = function (container, beats)`, vendored GSAP under `vendor/`, and a
`TIMING-MANIFEST.md` carrying per-beat provenance. Week 2 uses that same layout. You are
not redesigning it.

What you ARE doing is lifting the genuinely week-independent parts up one level so both
weeks stop carrying their own copy:

    animation/shared/base.css
    animation/shared/base.js
    animation/shared/personal_tokens_v1_0.css
    animation/shared/vendor/gsap.min.js
    animation/shared/vendor/CustomEase.min.js

Copy them up only where wk-01's copy is byte-identical to what wk-02 needs. If a file
would have to change to serve both weeks, leave it alone and note it — a shared layer
that forces edits into shipped work is worse than a duplicated file. wk-01 keeps its own
copies and keeps working; migrating it is a separate, deliberate job, not a side effect
of building wk-02. Week-specific things (`timing.js`, `scenes/`, `index.html`, `source/`)
always stay inside the week.

TASK

1. Extract the shared layer as above. Verify wk-01 still opens and plays unchanged
   afterwards. If it doesn't, revert the extraction and build wk-02 self-contained.

2. Scaffold `animation/wk-02/` mirroring wk-01:
     scenes/scene1.js .. scene5.js     one per scene, same IIFE + HF.scenes.sceneN shape
     shared/timing.js                  HF_BEATS: per scene {start, end, beats:{bN:{abs, rel, source}}}
     index.html                        sequences all five on one master timeline
     source/                           where wk02_narration.srt lands when it exists
     TIMING-MANIFEST.md                derivation table, generated not hand-written

3. Build all 5 scenes from the FOCA brief. Each implements its Visual Direction and
   Animation Beat Sheet exactly: same node count, same motion, same hold durations, same
   token spec. Scene 2 is the only scene permitted to use `--yz-break`; Scene 4 opens in
   the break state and resolves out of it on beat 1.

4. Timing model. There is no Synthesia SRT for Week 2 yet, so build in two phases and keep
   them strictly separate.

   a. PROVISIONAL — with no SRT present, derive each beat from Avatar Script word counts at
      ~150 wpm, cumulative across scenes. Mark every beat `source: 'provisional'` in
      timing.js and render a visible PROVISIONAL watermark in index.html, so a provisional
      build can never be mistaken for a final one.

   b. DERIVED — when `source/wk02_narration.srt` exists, re-resolve every beat from real cue
      boundaries, rewrite timing.js and TIMING-MANIFEST.md, and drop the watermark. Nothing
      else rebuilds. No scene file is touched.

   Resolution rules for (b), identical to Week 1: if a trigger phrase is a full cue's text or
   its trailing clause, the beat settles at that cue's END. If the phrase is a non-trailing
   clause, or several beats share one cue, interpolate within the cue by the character offset
   of the phrase's end, scaled onto the cue's duration — proportional, never an even split by
   beat count. If a phrase can't be located, leave the beat provisional, mark it
   `UNRESOLVED`, and report it. Never invent a number.

   Week 1 is the argument for doing it this way: its design brief estimated 74s, the real SRT
   came back at 62.695s, and the SRT won. Expect wk-02's ~65s estimate to move too.

5. Provide a single documented command (`npm run retime` or equivalent) that performs 4b end
   to end: parse SRT, resolve beats, rewrite timing.js and the manifest, drop the watermark,
   and print what moved and by how much.

6. Add `preflight.mjs` to the shared layer. It must fail loudly on:
   - any `--sa-*` token, in any file
   - any hardcoded colour, radius or duration the token file already defines
   - a rendered version string (the letter v followed by digits and a dot) in any frame
   - `--yz-break` outside Scenes 2 and 4
   - `--yz-signal` coverage above ~8% of frame area in any scene
   - Geist / Geist Mono absent locally (warn, fall back to system-ui, never silently)
   - any beat still `provisional` or `UNRESOLVED` when run as `preflight --final`

CONSTRAINTS
  - Do not modify anything under `wk-01/` beyond the byte-identical file promotion in step 1.
  - No SysAid product UI. No `--sa-*` tokens. This is personal-brand work.
  - No customer name, colleague name or tenant hostname in any frame, filename or comment.
  - No rendered version strings in any frame.
  - A scene claiming SRT-derived timing must have SRT-derived timing. A provisional build is
    honest; a provisional build presented as final is the exact failure the Week 1 post argues
    against. That is what the watermark and `preflight --final` exist to prevent.
  - Do not read from or write to anything under `Admin Course Dev/` or `animation_assets/`.
  - Local build only. Do not publish, upload or send anything anywhere.

STOP CONDITIONS
  - ../drafts/wk-02/foca-design-brief.md missing, or its scene count isn't 5 → halt, report.
  - Design brief and narration import disagree on scene count or order → halt and report the
    mismatch. Do not reconcile them yourself.
  - A Beat Sheet trigger phrase does not appear in that scene's Avatar Script → build the rest,
    mark that beat UNRESOLVED, report it. The Avatar Script is ground truth over the Beat
    Sheet's paraphrase when the two disagree.
  - Promoting a shared file would require editing wk-01 → stop promoting, keep wk-02
    self-contained, report which file and why.

COMPLETION SIGNAL
  Paths for the shared layer and every wk-02 output; confirmation wk-01 still plays unchanged;
  beats resolved vs. provisional vs. UNRESOLVED as three counts; preflight result; and the exact
  command to run when the Synthesia SRT lands.
