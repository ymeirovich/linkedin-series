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
rubric or a decision card. CI fails when a rule has no working home, or a post marked `ready` or `scheduled` has a HIGH
finding. Drafts are reported, not blocked; published posts are history.

**Rule schema.** Every rule carries `condition`, `action`, `owner`, `review_by` and `version` besides its theme, home and
sources; `fixtures` (`{pass, fail}`) is optional for now. The contract is `config/rule.schema.json`; `validateRules` in
`tools/ci/lib.mjs` enforces it and a test keeps the two in step. A past `review_by` is listed as MED, not blocked.

After rendering a video: `node tools/ci/render-record.mjs --post <slug> --video <path.mp4>` and commit the record.
After a model judges a rubric: `node tools/ci/judge-record.mjs --post <slug> --rule R19 --pass true --model <name> --note "..."`.

## When you rule on something
Log the touch in `hitl_log.tsv`. If the same question could come up again, add or extend a theme in `rules.yaml` with
its check in the same commit. A ruling without a check is not finished.

## Git
Branch per post or change (`post/wk-06`, `fix/closing-card`), pull request, CI passes, merge.
Hooks in `.githooks/` (enable once per clone: `git config core.hooksPath .githooks`): credential scan and 1 MiB cap,
leak check, 72-character subject, and the leak check plus tests before every push.
