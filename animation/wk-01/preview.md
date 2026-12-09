# Preview

No local server is required. Every asset this composition loads — GSAP,
the CustomEase plugin, the shared scaffolding, the token stylesheet, the
scene modules — is a local file referenced by a relative `<link>`/`<script
src>` path, and none of it uses `fetch()` or ES module imports (both of
which browsers block for `file://` pages). Plain `<link>`/`<script>` tags
load fine from `file://`.

## Full sequence

Open `index.html` directly in a browser:

```
open index.html
```

It autoplays the full ~63s sequence on one GSAP master timeline. A transport
bar at the bottom has a Play/Pause button and a scrub slider — drag the
slider to jump anywhere in the timeline; the composition is seek-safe; every
scene renders correctly at any scrubbed position, not just during forward
playback.

## Individual scenes

Each scene is also a standalone page, useful for reviewing one scene in
isolation without scrubbing through the whole sequence:

```
open scene-1.html
open scene-2.html
open scene-3.html
open scene-4.html
open scene-5.html
```

Each opens paused at its own first beat context and autoplays from its own
local time 0 (not the sequence's absolute SRT time), with the same
Play/Pause + scrub transport.

## What to expect

- A dark `--yz-ink` frame throughout — no gradients, no shadows, no rounded
  panels beyond the token's 4px radius.
- Scene 1: a single centred question fades up, its "?" strikes cyan
  (`--yz-signal`), then the whole line dims to muted.
- Scene 2: two mono-labelled panels draw in, a muted arrow draws
  right-to-left, nudges into place, then snaps and redraws in magenta
  (`--yz-break`) when the voice node jumps.
- Scene 3: a four-marker timeline draws in; a circle steps marker to
  marker, holding at each stop while the marker lights cyan and a "beat N"
  label appears.
- Scene 4: the same timeline (continuing from Scene 3's settled state) gains
  a mono SRT timecode strip with leader lines, replays its steps, flashes new
  timecode values, then reflows in one smooth, unsnapped pass.
- Scene 5: two stacked lines land the point, "consistently" lit in cyan,
  an 800ms hold, then everything fades to a single mono handle line.

## Known console output

The browser console will print two warnings on every page load:

```
[HyperFrames] Local font "Geist" is not declared via @font-face in this
build (no woff2 file present) — falling back to system-ui per
personal_tokens_v1_0.css.
[HyperFrames] Local font "Geist Mono" is not declared via @font-face in
this build (no woff2 file present) — falling back to system-ui per
personal_tokens_v1_0.css.
```

This is expected and intentional (build brief step 5): no Geist / Geist Mono
woff2 files exist anywhere in this project, so the composition falls back to
`system-ui` per the token file's own font stack — deliberately not silently.
