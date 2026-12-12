---
trigger: glob
globs: src/cli/commands/review.ts,src/review/**,catalog/agent/skills/**
---
# Review-prompt SoTA methodology (single source of truth)

This is the **only** place the SoTA facts behind the app's review/analysis
prompts live. `wp review gate` (`src/cli/commands/review.ts`), the review
execution supervisor (`src/review/execution/supervisor.ts`), and every
review/analysis skill under `catalog/agent/skills/` must **link to this doc**
rather than restate its facts — the field moves fast enough that duplicated
copies rot independently. `wp audit review-methodology-currency` fails once
`sota_reviewed` above is older than `staleness_threshold_days`.

## Why this doc exists

Reviews from `wp review gate` kept coming back incomplete — each round
surfaced a fresh subset of blockers, so convergence took many billable
rounds. Root cause: the review prompt asked reviewers to _find_ blockers but
never demanded one-pass exhaustiveness on the first pass, never asked for a
proposed fix per finding, and had no completeness self-check. The four
principles below are the fix, each grounded in a named, dated external
source.

## Adopted principles

### 1. Dimensional / checklist coverage, walked explicitly

A single free-form "review this diff" instruction under-elicits recall: the
model stops once it has produced _a_ plausible-looking review, not once it
has covered every risk class. Naming the dimensions (correctness, security,
concurrency, resource/recovery, test adequacy, scope/spec compliance,
documentation accuracy) and requiring an explicit "no blocker" or finding per
dimension forces the pass to be exhaustive rather than opportunistic.

- **Source:** Qodo (CodiumAI) PR-Agent, `pr_agent/settings/pr_reviewer_prompts.toml`
  (`qodo-ai/pr-agent`, `main` branch, fetched 2026-07-24) —
  <https://github.com/qodo-ai/pr-agent/blob/main/pr_agent/settings/pr_reviewer_prompts.toml>.
  Structures required output into named fields
  (`key_issues_to_review`, `security_concerns`, `relevant_tests`, …) instead
  of one free-form comment block, and instructs: _"Be direct about why
  something is a problem and the realistic scenario where it manifests."_
- **Source:** Anthropic, `anthropics/claude-code-action`,
  `examples/pr-review-comprehensive.yml` (fetched 2026-07-24) —
  <https://github.com/anthropics/claude-code-action/blob/main/examples/pr-review-comprehensive.yml>.
  Anthropic's own recommended comprehensive-review prompt enumerates named
  focus areas (code quality, security, performance, testing, documentation)
  rather than one undifferentiated instruction to "review this PR."

### 2. Grounding / evidence requirement per finding (Trigger + Severity + Fix)

Every finding must name a concrete triggering scenario and a proposed fix, not
just an assertion that something is wrong. This is the single highest-leverage
anti-hallucination lever available at the prompt layer: a model that has to
name the input/scenario that reproduces the bug cannot flag vague unease as a
blocker, and a required fix proposal converts a "you have a problem" round
into an actionable one instead of triggering another discovery round.

- **Source:** Qodo PR-Agent `pr_reviewer_prompts.toml` (as above). Its
  output schema requires that _"Each issue must identify a concrete problem
  with a realistic trigger scenario"_ and that each issue be _"discrete and
  actionable"_, and it prohibits cross-file speculation beyond what the diff
  context supports: _"Do not speculate that a change might break other code
  unless you can identify the specific affected code path from the diff
  context."_ (The earlier quote _"For lower-severity concerns, be certain
  before flagging"_ is no longer in the file at `d425c88e`; the trigger
  requirement above carries the same grounding.)

**Delivery blockers must cite checkable evidence, and the gate enforces it.**
A delivery BLOCKER must cite a failing test (a test-file path), a repro command
(in backticks), or a precise code location (`path:line` or `path:symbol`), with
the breaking input in the trigger. The gate classifies each blocker with
`classifyBlockerEvidence` (`src/review/blocker-evidence.ts`), publishes a
blocker that cites none of them as a recorded nit (`unevidenced-blocker`, in the
convergence decision list), and writes every blocker's evidence kind into the
artifact's `## Review lineage` section (`- blocker-evidence: <findingIndex>
<kind> | <title>`), so blocker precision per evidence kind can be joined against
later dispositions. Authenticated still-open prior blockers are never
downgraded by this rule, and the `WP_REVIEW_CONVERGENCE_DEMOTION=0` kill switch
disables the downgrade (kinds are still recorded). The prompt text and the
validator are built from the same module so they cannot drift. Plan blockers
cite specification text and are out of scope.

- **Source:** Sadowski et al., "Lessons from Building Static Analysis Tools at
  Google", CACM 61(4), 2018 (<https://doi.org/10.1145/3188720>). Tricorder
  measures "effective false positives" by whether developers act on a finding,
  and keeps a check only while that rate stays low.
- **Source:** McAleese et al., "LLM Critics Help Catch LLM Bugs", OpenAI, 2024
  (<https://arxiv.org/abs/2407.00215>). LLM critics hallucinate bugs, and the
  paper treats the number of real versus spurious findings as a precision-recall
  trade-off that must be controlled and measured.

### 3. Confidence-gated blocking, severity communicated honestly

Severity must be assigned per finding (BLOCKER vs. non-blocking) with an
explicit confidence/certainty note, and reviewers must not overstate impact.
This keeps the noisy tail (plausible-sounding but low-confidence findings)
visibly separated from the findings that should actually gate merge.

- **Source:** Cursor, official Bugbot docs, `cursor.com/docs/bugbot`
  (fetched 2026-07-24) — <https://cursor.com/docs/bugbot>. Bugbot reports
  high/medium severity per finding and is deliberately tuned toward
  high-confidence, high-severity issues over broad-but-noisy coverage;
  industry write-ups attribute its >70% resolution rate (vs. <30% for
  broader-coverage tools) to that discipline. (Not re-confirmed 2026-11-17:
  the current page describes bug, security and code-quality findings and reads
  prior PR comments to avoid duplicate suggestions, but no longer states
  per-finding severity or confidence tuning. The Qodo source below carries
  this principle on its own.)
- **Source:** Qodo PR-Agent `pr_reviewer_prompts.toml` (as above): _"Communicate
  severity accurately. Do not overstate impact."_

**Plan-time test-matrix completeness is triage metadata, not a blocker.** The
plan prompt carries a PLANNED-TEST completeness calibration
(`PLAN_TEST_COMPLETENESS_CALIBRATION_LINE`, plan branch only): when a finding's
complete fix is adding more cases, shapes, paths, or files to a test the plan
commits to but has not yet written — and the plan already names a concrete
failing signal for the behavior — the finding routes to NIT. The unverifiable
direction stays BLOCKER (a claim no named test could fail, or an omitted case
that is itself the measured defect the plan exists to fix). Rationale, measured
2026-08-14 across three lineages under one reviewer: behavior-scoped acceptance
criteria approved in 2 rounds, while two test-matrix/oracle-scoped lineages ran
7 and 10 rounds without approval — every post-round-2 finding was enumeration
completeness, individually correct, and collectively non-terminating, because
test enumeration is infinitely subdividable and each fix enlarges the
re-reviewed artifact. The guarantee is not weakened: the **delivery** gate's
test-coverage dimension still blocks on "a claim asserted but not exercised by
a test that would FAIL if the claim were false", judged against the real tests,
where the question is finite. The calibration is deliberately absent from
`RE_REVIEW_GAP_PRIORITIZATION_INSTRUCTION`, which renders for both purposes; a
delivery re-review must never demote missing cases in already-written tests.
The effect is to be observed, not assumed: the tech-debt follow-up (h-057)
compares `wp review scoreboard --convergence` over the next three post-anchor
plan lineages against the anchored baseline recorded in the
`plan-test-completeness-nit` blueprint's task evidence, and prescribes revert
or escalation on a miss. Until that comparison is read, the calibration's only
evidence is the pre-land probe pair recorded in that blueprint.

### 4. Completeness pass on convergence rounds

When a review is a re-review after a prior rejection, the prompt must require
the reviewer to state a disposition (fixed / still-open / not-a-blocker) for
_every_ prior finding, and — on the **first** re-review round — to return all
remaining blockers together rather than trickling out one new finding per
round. Otherwise each round only proves "the specific things I looked for
this time are fixed," not "nothing else is wrong," and convergence never
terminates on the first re-review. From the second re-review round onward,
this exhaustiveness requirement is superseded by Principle 5's delta-anchored
adjudication contract: rounds still adjudicate every prior finding, but
"exhaustive" no longer means "re-derive the whole artifact from scratch" —
see Principle 5.

**One blocker bar, shared by every gate purpose.** Exhaustiveness only
terminates if "blocker" means something. Both the plan and delivery prompts
emit ONE shared fragment (`SHARED_BLOCKER_BAR_PROMPT_LINES` in
`src/cli/commands/review.ts`) carrying both bounding clauses: a finding needs a
concrete failing scenario before it may be flagged BLOCKER, and BLOCKER means
must-fix-to-ship. Do not add a purpose-specific rule that changes those
evidence or must-fix THRESHOLDS; change the shared fragment instead, or the
branches drift. Explicitly scoped ROUTING calibrations are the one sanctioned
exception: a named, purpose-scoped fragment may route a defined findings class
across the existing bar for one purpose (as
`PLAN_TEST_COMPLETENESS_CALIBRATION_LINE` routes planned-test enumeration to
NIT on the plan branch only, with its delivery exclusion asserted by tests).
Such a calibration must live in its own named constant with a single
purpose-scoped emission site, never inside the shared constants.

The plan branch previously carried neither clause while delivery carried both,
so plan review had no positive definition of the one word its verdict derives
from — only exclusions plus a circular rule ("if it requires another review,
classify it as BLOCKER") that closed on the disclosed "any blocker rejects".
Every underspecified detail was therefore self-escalating. That rule is deleted;
needing another look is a _consequence_ of severity, never a test for it.

- **Source:** Qodo PR-Agent `pr_reviewer_prompts.toml` (as above) — the
  general "be exhaustive, not incremental" framing this principle applies to
  convergence rounds specifically.
- **Source:** CodeRabbit, official docs, `docs.coderabbit.ai/guides/review-instructions`
  (fetched 2026-07-24) — <https://docs.coderabbit.ai/guides/review-instructions>.
  CodeRabbit's guidance to observe first and only add narrow path-scoped
  instructions "when something is consistently missed" reflects the same
  underlying problem this principle targets: incremental, round-by-round
  discovery is the default failure mode for review tooling, not an edge case.

### 5. Delta-anchored convergence rounds: adjudication over rediscovery

Once a lineage is past its first re-review, whole-artifact rediscovery stops
being the convergence mechanism and becomes the failure mode: a reviewer
re-reads content nothing changed and finds a fresh nitpick to justify another
round. The industry pattern that actually converges is to anchor each
subsequent round to what changed since the previous review, adjudicate the
carried-forward findings against that delta, and treat a deterministic
gate/config layer — not model judgment — as authoritative wherever the tool
draws a hard line (finding caps, resolution states, merge gates).

- **Source:** Google, "Tricorder: Building a Program Analysis Ecosystem" (ICSE
  2015), fetched 2026-08-12 —
  <https://research.google/pubs/tricorder-building-a-program-analysis-ecosystem/>.
  Tricorder shows only changed lines by default and puts a check on
  probation — hiding it from the default view — once reviewers mark enough of
  its findings "not useful," a deterministic, usage-driven demotion rather
  than a model judgment call.
- **Source:** Sourcery, "Anatomy of a Review," official docs, fetched
  2026-08-12 — <https://docs.sourcery.ai/reviews/anatomy-of-a-review/>.
  Re-reviews are resolution-oriented: the tool tracks which prior comments
  were addressed and caps the number of re-review passes per pull request,
  rather than re-running an open-ended rediscovery pass each time.
- **Source:** Ellipsis, official docs, "Code Review," fetched 2026-08-12 —
  <https://www.ellipsis.dev/docs/code-review>. States the delta invariant
  directly: a review covers the commits pushed since the last review, not the
  whole diff again — the same anchor this principle generalizes to plan-review
  rounds that lack a git diff.
- **Source:** Qodo (CodiumAI) PR-Agent, `pr_agent/settings/configuration.toml`
  (`qodo-ai/pr-agent`, fetched 2026-08-12) —
  <https://github.com/qodo-ai/pr-agent>. `num_max_findings` bounds findings
  per pass and `persistent_comment` updates one tracked comment across rounds
  instead of appending a fresh one each time — both are deterministic
  configuration, not a model-decided cap.
- **Source:** Codacy, "Codacy AI" docs, fetched 2026-08-12 —
  <https://docs.codacy.com/codacy-ai/codacy-ai/>. AI-enhanced comments are
  "optional, machine-generated suggestions", and the AI Reviewer builds on
  "deterministic, rule-based static code analysis" — the rule-based analysis,
  not the model's confidence, is the reliable layer. (Narrowed 2026-11-17: the
  current page no longer states an explicit precedence rule for when the two
  disagree.)
- **Source:** OpenAI, "LLM Critics Help Catch LLM Bugs" (CriticGPT,
  arXiv:2407.00215), fetched 2026-08-12 —
  <https://arxiv.org/abs/2407.00215>. Optimizing a critic for recall over
  nitpicks measurably increases nitpick rate — the same recall-pressure
  mechanism this repo's own corpus reproduces as round-over-round rediscovery
  on unchanged content (Principle 3's confidence gating is the mitigation;
  Principle 5's delta anchor removes the incentive to rediscover at all).
- **Source:** Amiangshu Bosu et al., "Characteristics of Useful Code Reviews:
  An Empirical Study at Microsoft" (MSR 2015), fetched 2026-08-12 —
  <https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/bosu2015useful.pdf>.
  83% of useful review comments on a change land in the first two review
  iterations — the empirical basis for treating later rounds as adjudication
  of a shrinking carried-forward set rather than a fresh discovery pass.

This repo's own contract implementing this principle — a persisted-snapshot
delta, a cumulative injected prior-finding set, and a deterministic
classification of new findings against that delta — is enforced by the gate,
not merely advisory: **Principles 3 through 5 are enforced by the gate.**
`src/review/convergence.ts` (`adjudicateFindings`, applied before
`classifyParsedProviderOutput`) and `src/review/authority-baseline.ts`
(`resolveTerminalBaseline`, `resolveReviewScopeMode`) implement
confidence-gated demotion (Principle 3), the completeness pass (Principle 4),
and delta-anchored adjudication (Principle 5) as verdict-affecting logic, not
prompt wording alone. This doc states the external evidence for the
mechanism, not the mechanics.

### 6. Inspection provenance on approvals and post-correction rounds

`classifyBlockerEvidence` (`src/review/blocker-evidence.ts`) audits findings
whose `severity` is `"blocker"`, leaving zero-finding `approve` verdicts and
post-correction completions unchecked if inspection evidence is omitted. To
prevent premature approvals and narration-only completions:

- **Approvals carry inspection provenance.** Every manual or skill-driven review
  (including `approve` and `approve-with-nits`) must name the changed files and
  commands actually inspected.
- **Corrections require renewed inspection, never Finish alone.** When a
  reviewer or agent is corrected for a missed tool or missed inspection step, it
  must execute the missing inspection and cite the new observation before
  submitting a verdict or finishing. Calling Finish (or re-submitting an
  unchanged approval) without renewed inspection is invalid.
- **Mechanical companion (`toolUseCount`).** In `src/review/execution/`, the
  stream adapters and execution supervisor count deduplicated inspection tool
  activity (`toolUseCount`) on `ReviewRunSummary` (excluding schema-emission and
  reasoning frames) and warn when a `repositoryAccess: "read-only"` review
  completes with `toolUseCount === 0`.

## Typed output is the gate contract

The review gate consumes exactly one schema-valid JSON object, never Markdown
headings or a standalone verdict line. Each finding has `severity`, `title`,
`location`, `trigger`, `impact`, `fix`, and `confidence`; the gate derives the
verdict deterministically: any blocker rejects, otherwise any nit approves with
nits, otherwise it approves. Invalid output is an incomplete review, never an
implicit approval or rejection.

The finding fields make the model's reasoning auditable, but they do not make a
low-confidence concern automatically blocking. Reviewers must use a blocker only
when they can name a concrete trigger and impact. A blocker from a completed
review remains blocking until the author records an evidence-backed structured
`review_dispositions` entry. Nits never enter the convergence disposition loop.

Native schema enforcement is used where the host supports it; other compatible
CLI transports receive the same strict JSON prompt and are validated at the
gate boundary. Legacy v2 ledger artifacts retain a bounded Markdown reader only
for historical evidence; new events never derive machine semantics from prose.

- **Source:** Greptile, "Models are worse at reviewing their own code"
  (`greptile.com/blog/model-inversion`, dated 2026-07-21) —
  <https://www.greptile.com/blog/model-inversion>. Reviewing models under-recall
  bugs of the same category they themselves tend to introduce (Opus: 53.7%
  recall reviewing its own code vs. 62.0% reviewing GPT-written code; GPT 5.5:
  50.5% vs. 60.0% symmetrically) — a model's self-assessment of its own or a
  peer's severity is not a trustworthy discriminator to gate on. The same post
  documents Opus over-flagging when uncertain (7-8 comments/review vs. GPT's
  1-2), "hedging on whether something is a bug or a deliberate choice" —
  exactly the false-positive-through-self-severity failure mode this repo's
  gate must not inherit.

## Review-loop health instrumentation

The five principles above are prompt design; none of them by itself bounds
how many rounds a review loop takes. One mechanism from the
`review-loop-health-guardrails` blueprint addresses the operational side
without changing this doc's prompt methodology:

- **`wp audit review-loop-health`** (also a row in `wp doctor` and `wp fleet
status`) reads every `review-events.jsonl` ledger reachable from the local
  fleet worktree registry and reports warn/fail against one `as-const`
  threshold table (`REVIEW_LOOP_HEALTH_THRESHOLDS`, `src/audit/_budgets.ts`),
  calibrated against the baseline measured in
  `docs/postmortems/2026-09-09-review-gate-loop.md`. The weekly scheduled
  workflow runs the same audit from a `main`-only checkout, where no fleet
  registry exists, so its coverage is exactly every committed `blueprints/**`
  ledger on `main` — the walk applies no lifecycle-folder filter, so active
  folders count too — a main-branch subset, never a full-fleet claim.

The audit is blocking at the gate's soft base for OPEN lineages: an open
lineage at or past the base fails when the gate's own continuation decision
would stop it. The audit derives that decision's inputs from the lineage's
ledger and never defines progress itself (`src/audit/_budgets.ts` owns the
rule id and the terminal lifecycle folders; `src/review/budgets.ts` owns the
decision). A lineage is closed, and advisory, when its current subject is
approved, it holds an exhaustion terminal record for its CURRENT review-budget
version, or its blueprint sits in a terminal lifecycle; a lineage whose verdict
records carry no subject digest stays advisory. The gate writes that terminal
record itself when it refuses a dispatch for a spent budget (stage
`budget-termination`, classification `review-budget-exhausted`), so the record
is committed rather than session-local. Closure compares the recorded version
with the lineage's current one: a record left by a budget version that has
since gained capacity is inert history, not closure. Below the base the audit
is advisory only.

The gate's own round-limit enforcement is not this audit's job: it surfaces a
stalled lineage early, and the gate remains the actual admission decision.

## Non-goals

- This doc does not claim a measured reduction in `wp review gate` round count
  from these changes. It claims the mechanism: one-pass dimensional
  completeness, typed Trigger/Impact/Fix grounding, and dispositions only for
  blockers.
- This doc does not recommend multi-model fan-out (routing the same diff to
  several reviewers) as a default. Fan-out is a spend multiplier; where
  the app adopts it, it is opt-in and off by default (see
  `catalog/agent/rules/pre-implementation.md` review-budget discipline).

## Staleness

`sota_reviewed` above must be refreshed at least every
`staleness_threshold_days` (90) days given how fast AI code-review tooling
moves — sources cited here are all from the same 90-day window and a tool's
prompt design changes without notice. `wp audit review-methodology-currency`
enforces this mechanically; re-run `best-practice-research` against the
sources above (plus any newly relevant tool) before bumping the date.

### Re-verification of 2026-11-17

Every cited source was fetched again on 2026-11-17 before `sota_reviewed` was
bumped: GitHub files through `gh api repos/<owner>/<repo>/contents/<path>`,
other pages through the repository's bounded fetch path
(`session_fetch_and_index`).

| Source                                                                | Re-checked                                             | Claim still holds?                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Qodo `pr_reviewer_prompts.toml`                                       | `main` at `d425c88e` (changed 2026-11-14)              | Yes for the named output fields, "Be direct about why…", "Do not speculate…" and "Communicate severity accurately. Do not overstate impact."; the "be certain before flagging" quote is gone and was replaced in Principle 2 by the current trigger requirement. |
| Qodo `configuration.toml`                                             | `main` at `c08902ed` (changed 2026-11-16)              | Yes: `num_max_findings = 6` and `persistent_comment=true` are still configuration.                                                                                                                                                                               |
| Anthropic `claude-code-action` `examples/pr-review-comprehensive.yml` | `main` at `ba45bb95` (changed 2026-01-27)              | Yes: five named focus areas; Principle 1 now lists all five.                                                                                                                                                                                                     |
| Cursor Bugbot docs                                                    | `cursor.com/docs/bugbot.md`                            | Partly: the severity and confidence statements are no longer on the page (noted in Principle 3).                                                                                                                                                                 |
| CodeRabbit review instructions                                        | `docs.coderabbit.ai/guides/review-instructions.md`     | Yes: "Observe a few reviews first. If something is consistently missed…".                                                                                                                                                                                        |
| Tricorder (ICSE 2015)                                                 | research.google publication page                       | Yes: the publication resolves; the probation mechanism is in the paper body, which this page does not reproduce.                                                                                                                                                 |
| Sourcery "Anatomy of a Review"                                        | docs page                                              | Yes: re-reviews run after every commit, do less than the first review, and are capped at five automatic re-reviews per pull request.                                                                                                                             |
| Ellipsis code review                                                  | docs page                                              | Yes: "A reviewer only sees commits it has not reviewed before".                                                                                                                                                                                                  |
| Codacy AI                                                             | `codacy/docs` `docs/codacy-ai/codacy-ai.md`            | Narrowed (see Principle 5): no explicit precedence rule on the current page.                                                                                                                                                                                     |
| arXiv:2407.00215                                                      | abstract page                                          | Yes for the title and the hallucinated-bug trade-off; the nitpick-rate result is in the paper body.                                                                                                                                                              |
| Sadowski et al., CACM 2018 (DOI)                                      | not re-fetched: the publisher returned HTTP 403        | Unchanged published paper; claim kept as cited.                                                                                                                                                                                                                  |
| Bosu et al., MSR 2015 (PDF)                                           | not re-fetched: the PDF exceeds the bounded fetch cap  | Unchanged published paper; claim kept as cited.                                                                                                                                                                                                                  |
| Greptile "model inversion" (dated 2026-07-21)                         | not re-fetched: the page exceeds the bounded fetch cap | Dated post; claim kept as cited.                                                                                                                                                                                                                                 |
