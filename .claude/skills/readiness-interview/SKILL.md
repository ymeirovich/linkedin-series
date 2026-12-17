---
name: readiness-interview
description: Runs the readiness interview for a pack. It asks the open setup questions in numbered rounds with a recommended answer each, records every reply through the readiness CLI, and ends when the gate says PASS and the operator confirms. For the operator to invoke; never run it inside a batch run.
disable-model-invocation: true
argument-hint: <pack root> [rulings files…]
---

# Readiness interview

You ask. A script decides. You never judge whether an answer is good enough: the CLI accepts or refuses it, and the gate says PASS or FAIL.
Only the operator starts this. Never run it inside a `va` batch run.

## Start

1. The pack root is the first argument; with none, the current folder. Call it `<root>`.
2. Every CLI call has this form, with `<repo>` the folder this skill lives in (the LinkedIn Series repo):
   `node "<repo>/tools/readiness/readiness.mjs" frontier --json --root "<root>"`
   Only these commands exist: `frontier`, `next`, `init`, `answer`, `waive`, `unwaive`, `regen`, `coverage`, and the gate (the same script with the answers file as its argument).
3. Read the rulings files named in the arguments before anything else. If none are named, ask once which files hold the standing rulings, then read those.
4. If `<root>/pack.answers.yaml` does not exist, ask for the pack name and its modules, then run
   `node "<repo>/tools/readiness/readiness.mjs" init --pack "<name>" --modules "<a,b>" --root "<root>"`.

## Each round

Run `frontier --json`. An empty list means go to End. Otherwise ask every question in it at once, numbered `Q1`, `Q2`, and so on, must questions first.

For each question:
- Say what the slot's `ask` says, in plain words.
- If it has a `problem`, say what failed and give the slot's `reject_hint`.
- Give a recommended answer, worded so that "yes" accepts it, and name the ruling or file it comes from. Recommendations must respect the standing rulings.
- Where only the operator can know (a date, a person, an account, a tenant), give no recommendation: say so and ask.
- Look facts up in the pack's own files instead of asking for them. Do the lookups yourself by reading files; start nothing else.

## Recording

After the operator replies, record each answer through the CLI:

`node "<repo>/tools/readiness/readiness.mjs" answer <slot> --value '<value>' --words "<the operator's reply, verbatim>" --source "interview <date>; <the ruling or file the recommendation came from, if they accepted it>" --root "<root>"`

- A "yes" records the recommended value, with `--words "yes"`.
- A refused value: show the CLI's reason, and ask again in the next round.
- Waive only when the operator asks, with their reason and a review date:
  `node "<repo>/tools/readiness/readiness.mjs" waive <slot> --reason "<their reason>" --review-by <date> --root "<root>"`.
  If the CLI refuses because other questions depend on it, say which, and ask whether to answer it or to waive those too.
- To turn a waived question into an answer, run `unwaive <slot>` first, then `answer`.
- If a reply contradicts a standing ruling, say which ruling and ask whether the reply replaces it. Record only after they say so.
- After each write, show the `STATUS` line the CLI prints.

## Never

- Edit `pack.answers.yaml` by hand. Every answer and waiver goes through the CLI.
- Put a private value into an answer. Point at it with `private_ref` and a key instead.
- Print or quote the contents of a private file.
- Make up the operator's words. `--words` is what they typed.

## End

When `frontier --json` is empty, run the gate:
`node "<repo>/tools/readiness/readiness.mjs" "<root>/pack.answers.yaml" --root "<root>"`.

- PASS: show its summary line and the waivers with their review dates. Ask the operator to confirm the answers reflect what they meant. Then stop.
- FAIL with nothing askable: show each blocker and what clears it. Then stop.

The session ends on the gate's verdict and the operator's confirmation, not on a feeling that everything was covered.
