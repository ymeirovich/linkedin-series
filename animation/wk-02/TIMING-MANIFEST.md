# Timing Manifest — Week 2: "Fix the root, not the leaf"

GENERATED FILE — do not hand-edit. Produced by `scripts/build-timing.mjs`.

**Status: PROVISIONAL.** No `source/wk02_narration.srt` exists yet. Every timestamp below is estimated from Avatar Script word counts at 150 wpm (0.4s/word), cumulative across scenes — never hand-fitted. Run `npm run retime` once the Synthesia SRT lands.

Total runtime: **67.6s**.

## scene1 (0s–12s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| b1 | "you find a mistake in a document" | 3.2 | provisional |
| b2 | "Do you fix the one you're looking at" | 6.4 | provisional |
| b3 | "fix the one they're looking at" | 12 | provisional |

## scene2 (12s–25.2s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| b1 | "fix the one that's open" | 16 | provisional |
| b2 | "It's right there" | 17.2 | provisional |
| b3 | "The fix takes ten seconds" | 19.2 | provisional |
| b4 | "everything else it fed" | 25.2 | provisional |

## scene3 (25.2s–42s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| b1 | "the same small set of references" | 29.2 | provisional |
| b2 | "Picture it as a tree" | 31.2 | provisional |
| b3 | "The reference is the root" | 33.2 | provisional |
| b4 | "a leaf grown from that root" | 38 | provisional |
| b5 | "every leaf grown from it follows" | 42 | provisional |

## scene4 (42s–56.4s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| b1 | "Fix the reference once" | 43.6 | provisional |
| b2 | "regenerate everything under it" | 45.6 | provisional |
| b3 | "Slower, the first time" | 47.2 | provisional |
| b4 | "correct because of how it was made" | 52 | provisional |
| b5 | "someone remembered to go check it by hand" | 56.4 | provisional |

## scene5 (56.4s–67.6s)

| Beat | Trigger phrase | Timestamp (s) | Source |
|---|---|---|---|
| b1 | "rarely the mistake" | 60 | provisional |
| b2 | "one document upstream, and it's still there" | 63.2 | provisional |
| b3 | "I stopped fixing documents" | 64.8 | provisional |
| b4 | "every time" | 67.6 | provisional |

## Coverage

- 0 beat(s) resolved from real cue boundaries.
- 21 beat(s) still provisional (150wpm estimate).
- 0 beat(s) UNRESOLVED (trigger phrase not found in its scene's cue range).

## Build notes (fixed — apply regardless of provisional/derived mode)

- **Scene 2, which leaf is "the one that's open":** the Beat Sheet names no specific leaf. This build uses the leftmost leaf (`leaf 1`) for Beats 2–3's single false fix; the root and the other two leaves (`leaf 2`, `leaf 3`) carry Beat 4's unresolved `--yz-break` pulse. An arbitrary but consistent choice, not a timing derivation.
- **Scene 4 Token Spec vs. Beat Sheet on when `--yz-break` clears:** the Token Spec line "No `--yz-break` remaining after beat 1" reads literally as contradicting the Beat Sheet's own staging, where Beat 1 patches only the root and Beats 2–3 patch the three leaves in sequence. This build follows the Beat Sheet (ground truth per the project prompt) and reads the Token Spec line as "no break remains once the propagation finishes" rather than "immediately after beat 1." Flagged here rather than silently resolved.
