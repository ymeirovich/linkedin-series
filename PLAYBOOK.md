# Lane SERIES — playbook

Version 0.1 · 2026-12-18 · owner: Yitzchak. Stable procedure for the lane. Live status (what's done, what's next today, open issues) stays in the latest handoff. A ruling that changes anything below updates this file in the same commit.

## 1. Goal and done
- Weekly LinkedIn post + Substack article + short video, produced by a config-driven pipeline in `~/Documents/LinkedIn Series` (github.com/ymeirovich/linkedin-series).
- **Batch 1 done:** wk-05, pain-value-map (LinkedIn-only) and budgets (first 3D video) each pass CI with text + video, are reviewed once by the operator, and are scheduled by him in LinkedIn's scheduler.
- **Phase done:** a new structured process (first: Migrate to Spaces) starts from a readiness interview that blocks until PASS, writes `pack.answers.yaml` and config, and runs on the shared engine with no engine edits beyond a listed, versioned gap list.

## 2. Run sequence (ruled order)
- SER-A9 card 2 = A, with SER-A12 card 2 = A and SER-A8 card 10 = A:
  M1 → R1 → R2 → R3 → V0 → SER-P2 → T0d2 → T0f1 → T0f2 → T0c → T0g → batch 1 (SER-01 ×2, SER-DR budgets, SER-01 budgets, SER-03a, SER-T0h1, SER-T0h2, then per post SER-02a → 02b command step → va close) → remove six LinkedIn assumptions → extract + repoint → Migrate to Spaces interview. LinkedIn readiness interview: any time before 2027-01-31.
- Engine runs (boundary, remove six LinkedIn assumptions, extract and repoint; SER-A9 card 1 = A) are placed by card SER-A13 before T0d2 is written.
- The next run is the first row in `ACD/LinkedIn-Series/prompts/PROMPT_INDEX.md` that is READY and whose predecessor is DONE.

## 3. Git pattern
- **LS repo:** every change on its own branch (`post/wk-06`, `fix/closing-card`) → PR → CI green → `--ff-only` merge **by the operator**. Hooks in `.githooks/` (credential scan, 1 MiB cap, leak check); enable once per clone with `git config core.hooksPath .githooks`.
- **`private/`:** its own local repo, no remote. Never pushed anywhere.
- **`ACD/LinkedIn-Series/`** (prompts, cards, closeouts, handoffs) is under git-ignored `Admin Course Dev/`: no history, so verify changes with `find <dir> -type f -mmin -N`.
- Video_Animations main folder: SERIES runs never stage files there.

## 4. Stop points (the only times the operator is asked)
- A decision card (Decision Card Standard v1.1, six families, file `DECISION_CARDS_<id>.md`, linted).
- The readiness interview: `/readiness-interview` is operator-invoked only, never inside a `va` run.
- Post review (once per post) and pressing Schedule in LinkedIn (User Agreement §8.2).
- Publishing a post: moving folders from `private/` to `published/` after a leak check of every moved file.
- Merging a PR (until the operator rules otherwise).
- Budget stop or projected overrun; a run that fails after one retry; CI red.
- A new npm dependency.

**Never automated:** anything on LinkedIn (posting, scheduling, scraping, reading pages; `lnkd.in` and `linkedin.com` refuse fetches). Analytics demographics are never read, copied or logged.

## 5. Where state lives
| What | Where |
|---|---|
| Run list and status | `ACD/LinkedIn-Series/prompts/PROMPT_INDEX.md` |
| Rulings and cards | `ACD/LinkedIn-Series/cards/` |
| Closeouts, handoffs | `ACD/LinkedIn-Series/closeouts/`, `…/handoff/` |
| Operator touches | `hitl_log.tsv` (LS repo) |
| Rules, formats, readiness answers | `rules.yaml`, `config/`, `pack.answers.yaml` (LS repo) |
| Project docs | "Social media posts" project: `pipeline-map.md`, `readiness-design.md`, `adaptive-pipeline-design.md`, `series-charter.md`, `lessons-learned.md` |
| Cross-lane | `ACD/pipeline/staging/PIPELINE/` and `…/PILOT/` notes |

## 6. Lane rules
- Prompts: v3.5 §9 template; `recommend_route.py` header; `estimate_budget.py --check` PASS; split above 40 calls; indexed before handoff.
- Costs in weighted tokens and operator touches, never dollars.
- Numbers only from evidence or files read; otherwise `[NEEDS NUMBER]`.
- A ruling that will recur becomes a rule in `rules.yaml` with its check and fixtures in the same commit. A ruling without a check is not finished.
- Ideas from outside skill packs are ported as rules with fixtures, never installed.
- "Copy the scaffold, never the engine."
- `grilling` uses unbudgeted sub-agents: interactive only, never inside `va` runs.

## 7. Known traps
- The SessionEnd hook leaves stale SERIES locks; a stale lock should not block `va`.
- Before acting on a pasted ruling, check `git log -1` and `git diff --cached --stat`: the state may have moved.
- Installing `Jakeschincariol/linkedin-agent-skill`: its rewriter changed a quote and broke an em dash.
- A short link is not a post URL (week 2's first URL pointed at the wrong activity).
- One analytics export does not cover a date range: single-post exports only.
