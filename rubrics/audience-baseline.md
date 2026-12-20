# Rubric R35 — the post explains from a basic-prompting baseline

Source: operator ruling 2026-12-20 21:40. Applies to the LinkedIn post, the article and the narration.

## The baseline

The reader only writes simple prompts. They do not know that tokens are what AI use is measured and paid in, that spend can
be controlled, or what an instrumented workflow or pipeline is. They are smart; they have just never needed these ideas.
Every such concept is introduced in plain words, with an everyday example, before it is used.

## What counts as an unexplained concept

Any of these used without an introduction:
- tokens, context (window), cost per run, budgets, spend limits, guards;
- pipelines, workflows, instrumented runs, headless runs, agents running unattended;
- model tiers (small, mid, large model) and why they cost differently;
- the series' own jargon: run ids, step names, gate names, rule ids (R17, R35), file or tool names.

Ordinary words that carry no hidden concept do not count.

## What "introduced" means

Both, and before the first use:
1. **Plain words**: one sentence a person who writes simple prompts would follow, with no other unexplained concept inside it.
2. **An everyday example**: something from outside software (a phone data plan, a taxi meter, a restaurant bill, a recipe).

A definition after the first use, a bare definition with no example, or a link to elsewhere does not count.

## Examples

PASS
- "Every word you send an AI is counted, like minutes on a phone plan. Those counted pieces are called tokens. Send a long
  message, pay for more of them." Then tokens are used freely.
- "A pipeline is a recipe the computer follows on its own: step one, step two, step three, like a bread machine. I built one
  that checks my posts." The pipeline is named only after this.

FAIL
- "I cut my token spend 40% by capping context per run." Nothing is introduced; three concepts are assumed.
- "The headless run failed at step 4 of the pipeline." Jargon with no plain words and no example, and the reader cannot
  tell what a headless run is.

## How to judge

Read the whole text of each artifact the rule applies to, in order. Find the first line that relies on a concept from the
list above that has not yet been introduced as defined here.
- None found: `PASS`.
- Found: `FAIL`. Quote that line word for word (under 20 words) and give one reason: which concept, and what is missing
  (plain words, example, or placed too late).

Answer format: `PASS` or `FAIL` — <note: the quoted line, then the one reason>
