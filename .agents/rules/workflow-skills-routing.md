---
description: Webpresso workflow and browser skills
trigger: model_decision
---
# Webpresso workflow and browser skills

Webpresso ships curated workflow, review, browser, QA, design, and DX skills as native app package assets (unprefixed; invoke when intent matches).

Default workflow/review skills: `claude`, `review`, `investigate`, `plan-eng-review`, `plan-ceo-review`, `plan-design-review`, `plan-devex-review`.
Default cleanup/repair skills: `fix`, `verify`, `ai-deslop`, `tooling-friction` (post-land MCP/CLI tips; blocked mid-flight → `in-flight-friction-report.md`), `sweep` (audit → parallel `ralplan` → `ultragoal` → 100% PRs merged).
Default browser/DX skills: `browse`, `devex-review`, `design-review`.

Folded replacements: `autoplan` → `plan-refine`, `health` → `verify`. `investigate` is the diagnosis lane `fix` composes when evidence is missing. `qa-only` and `qa` stay source-catalog only (outside `DEFAULT_PACKAGED_SKILL_SLUGS` today, so no packaged report-only `allowed-tools` audit).

## Ownership and provenance

- Source lives in the private workspace package `packages/workflow-skills`.
- Public assets are staged through `packages/workflow-skills/staging/allowlist.json`.
- Required MIT provenance is centralized in the package notice/provenance files and `THIRD-PARTY-NOTICES.md`.
- Refresh is manual blueprint work. Do not auto-sync from upstream or overwrite curated wording without preserving workflow intent and required attribution.
- Agents may refresh the OpenCode catalog rows and their last-fetch dates in place by running `wp run workflow-skills:refresh-opencode-reviewer-policy`; every structural change to that provenance — its schema, the provider-selection terms, the projection, the recipe, or the drift check — stays human-owned.
- Account membership is never a snapshot row. Which providers a given user has configured stays gate-time and box-local, read from the local credential store at use, so the refresh grant above does not reach it.

## Runtime boundary

Do not bundle dependency directories, generated host surfaces, native artifacts, or prebuilt browser payloads. Browser skills use Webpresso's Playwright-based runtime surface (`wp browser doctor`, `wp browser ensure`, `wp browser open`) and project-local preview/dev-server URLs when available.

## Mutation boundary

- `browse`, `devex-review`, and `design-review` are packaged report-first/read-only skills. Their `allowed-tools` frontmatter is audited disclosure for hosts that surface it; pretool-guard remains the enforced mutation backstop where host enforcement is unproven.
- `qa-only` is report-only in source wording but is not package-visible in the default plugin skill set today.
- `qa` may edit files only when the user explicitly requested fixes or grants a clear mutation gate after the report.

## Reviewer selection (the gate chooses, not the caller)

Skills pass `caller_model`, never a reviewer model; the gate selects a cross-family route under limits and the daily cost envelope — exhaustion refuses terminally and names the override door — and discloses it in `policy_selection`. `provider`/`model` is a human-only override.

## Review-methodology source of truth

`review`, `investigate`, `plan-eng-review`, `plan-ceo-review`,
`plan-design-review`, `plan-devex-review`, and `wp review gate`
(`src/cli/commands/review.ts`) all draw their review/analysis methodology from
ONE dated canonical doc:
[`catalog/agent/rules/review-methodology-sota.md`](review-methodology-sota.md)
(its `sota_reviewed` frontmatter holds the review date;
`wp audit review-methodology-currency` fails once it goes stale). Do not restate the doc's facts inline in a skill or prompt — link
to it. Three choices before touching review prompts:

- **Advisory severity only.** Per-finding severity/confidence is triage
  metadata for the author; the standalone verdict line stays the sole
  approval gate (LLM self-severity is unreliable — see the doc's caveat).
- **Dimensional fan-out is opt-in, default OFF.** Routing one diff to
  multiple dimension-specialist reviewers is a spend multiplier; it must
  never run by default.
- **Link, don't duplicate.** The doc is the only place the SoTA facts live;
  every consuming prompt/skill cites it instead of copying its content, so a
  fast-moving field only needs one place to refresh.

## Related surfaces

Map routing intent like this:

- repo facts and local code lookup → local search tools, `session_*`, and
  read-only repo inspection
- external docs or dependency evaluation → `best-practice-research` or
  `deep-research`
- debugging and regressions → `investigate` then `fix`
- bounded cleanup after behavior is green → `ai-deslop`
- multi-task / parallel execute → `ultragoal` + `/goal` (autopilot) (ready-queue, worktrees).
  Allocate model tier and reasoning effort per task before spawning, prefer a
  host-native orchestration primitive over reimplementing fan-out
  ([`model-effort-allocation.md`](./model-effort-allocation.md)), and enforce
  deterministic task-scope and worker-harness boundaries
  ([`non-frontier-boundaries.md`](./non-frontier-boundaries.md)).
- local completeness → `/verify` then `wp ci-preflight` before push; merge-ready
  outside voice → `/verify --merge-ready` (exactly one sequential outside
  reviewer unless user sets N). Do not use remote CI as the first debugger
  (`ci-cost-local-first`).
- land / merge / "merge it" → `/land` or `verify --merge-ready` + `land-policy`
  (classify → gates → dual labels; never invent a land-now skip). Details:
  `catalog/agent/skills/verify/SKILL.md` Phase 6 and `land-policy`.
- finished change → commit (fresh worktree: `vp install` first; never
  `--no-verify`), push, open the PR without asking, then land it or take its
  next step (`land-policy` § Ship finished work, § Land what you open)
- cross-session / cross-host continue → `handoff` (`session_context`, no
  transcript paste). Capped channel: pull first — coordinator:
  `fleet_status` role / `wp fleet status`; worker:
  manifest, `session_context`, blueprint task lists, `fleet_status`
  (bounded read); sends exceptions-only,
  counted (warn 6 / routine-stop 8 / reserve 2 control; canary draws from
  the reserve); judgment sends ride the typed request envelope (ADR 0004) or
  are named in the manifest; ~10/user turn as of 2026-10-31 (#94000; rescale
  if cap differs)

Use the full wp MCP tools surface for tests, lint, typecheck, audits, session memory,
ultragoal, worktrees, PRs, and quality gates — not shell reimplementations; stay
within `review_budget` (0 local / 1 merge-ready).

## Freeform → skill map

Load the skill **before** thrashing.

| User freeform (examples)                                                   | Route                                                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| take a step back / evaluate / don't thrash / parallel plan                 | `plan-refine` / `ralplan`                                                 |
| research then plan / ground the plan / consensus plan before code          | `ralplan` (code dive → BPR → blueprint → plan-* → plan-refine)            |
| don't assume / interview / grill requirements / 100% confidence pre-code   | `deep-interview`                                                          |
| root cause / why / deeper issue / before fix                               | `investigate` then `fix`                                                  |
| fix root cause not symptom / blockers / pre-existing issue                 | `fix` (`fix_budget` 1 in controllers)                                     |
| tooling inefficiency / MCP not bin/wp / hook resistance                    | `fix` bounded + `hooks-doctor` if install; overflow → `tech-debt`         |
| merge ready / land / merge it / create PR and merge                        | `/land` or `verify --merge-ready` + `land-policy`                         |
| should I commit / open a PR? / PR left open / hook crash in fresh worktree | `land-policy` § Ship finished work, § Land what you open                  |
| 600 reviews / outside voice stampede                                       | `review_budget` 0 local / 1 merge-ready; no multi-host fan-out            |
| delivery-reject thrash / re-gate / grant loop                              | `report_delivery_reject`; 5 rounds → auto escalation; no new human grants |
| elegance / deslop / simplify after green                                   | `ai-deslop` then `verify`                                                 |
| full autopilot / sleep / overnight / spawn many parallel                   | `ultragoal` / `autopilot` **with budgets** (reject unbound sleep)         |
| evaluate what's done vs left / sweep follow-ups + friction / merge 100%    | `sweep` (audit → parallel `ralplan` → `ultragoal` → 100% PRs merged)      |
| implement the plan                                                         | execute only after an approved plan                                       |
| sync origin/main / align / main failing                                    | Phase 0 preflight (plan/fix/ultragoal)                                    |
| primary dirty/detached / never again                                       | stop; managed worktree; never thrash primary                              |
| continuation / take over / resume other host session                       | `handoff`                                                                 |
| SOTA / what others do / external best practice                             | `best-practice-research` (early when uncertain)                           |
| tech debt capture / overflow from fix_budget                               | `tech-debt`                                                               |
| broken hooks / pretooluse / plugin not firing                              | `hooks-doctor`                                                            |

Default packaged skill **description** budget: 120 bytes
(`DEFAULT_PACKAGED_SKILL_DESCRIPTION_MAX_BYTES`). Put long freeform lists in
this map and skill bodies, not frontmatter.
