---
description: Pre-implementation rules
trigger: model_decision
---
# Pre-Implementation Rules

Applies before non-trivial implementation (new features, bug fixes with
unclear repro, refactors). Skip blueprint/planning for pure typo, rename, and
mechanical one-line fixes; reuse evaluation still applies to functionality.

## Surface Multiple Interpretations

When a request admits more than one plausible reading, list them with rough
effort/tradeoffs and ask — do not pick silently.

If only one reading is plausible, proceed and state the reading in one
sentence before editing.

## Define Verifiable Success Criteria

Before editing, state the signal that proves the change is done. Vague plans
("review and improve", "clean up") are not acceptable.

Acceptable signals:

- A failing test that must pass (preferred for bug fixes)
- A specific QA command from the consumer repo's command surface that must
  exit green (e.g. the repo's full QA recipe, or a targeted e2e suite)
- A reproducible repro step whose observed output changes

For UI changes, the signal is an end-to-end test (Playwright spec or equivalent)
under the consumer repo's e2e directory, not manual click-through.

## Executor checklist (top measured rejection causes)

- Prove failure, cancellation and refusal paths; show each new test failing
  against the unfixed code.
- Never report success from a partial or failed run (fail closed).
- Never execute untrusted repo content (review packets, fixtures, PR heads)
  outside its sandbox; your own checkout's `wp` verification is exempt.
- Bound work and descendant processes; clean up on every exit path.
- Do not overclaim in docs/errata; claim only what a test proves.
- Security parsers: allow-list a closed grammar; deny-lists never converge.

## Open-source-first reuse gate

Any functionality or design decision — one-line, trivial, task-local included —
needs the proportionate reuse evaluation in the authoritative
[open-source-first rule](./open-source-first.md); only a purely mechanical typo
or rename with no functionality or design choice skips it. This gate precedes
the blueprint gate, changes no ownership, worker isolation, or gate order, and
task-local only scales depth.

## Blueprint gate

Runbook: [same-owner isolation](../../../docs/runbooks/owner-isolation-recovery.md). cd/rebind ≠ native entry; isolated-switch refusal: authorized keep/re-entry, no move.

### Iron law (order is mandatory)

For non-trivial work the **only** legal order is:

1. **draft** blueprint on the `bp/<slug>` owner worktree (plan text only — no product source)
2. **plan outside approval** → promote **draft → planned**
3. **in-progress** implementation of source
4. **delivery outside approval** on exact base/authority SHAs
5. **completed** owner in the landing PR

**Anti-patterns (forbidden):**

- **implement-then-owner** — write product source first, then invent
  `blueprints/completed/<slug>/` or a freeform `Blueprint-exempt:` so land
  looks clean. That destroys the value of blueprints.
- **draft-while-coding** — keep status `draft` while editing implement-paths
  (`src/**`, etc.). Draft is for plan authoring only; pretool denies
  implement-path `Edit`/`Write` until the bound `bp/<slug>` lifecycle folder is
  `planned`|`in-progress`|`completed`. Managed `agent/*` worktrees cannot edit
  implement-paths without an explicit `bp/<slug>` branch binding.

`Blueprint-exempt:` is **not** a general skip. CI accepts it only for
mechanical trivial cases (markdown-only; or a single non-sensitive path with
a typo/rename/one-line/doc-only/dependabot reason). Multi-file implement-path
PRs cannot launder via exempt trailers.

A blueprint must exist in `blueprints/draft/` or a more advanced lifecycle
directory before implementation begins on any non-trivial change. Agents with
native MCP use the versioned three-call flow:

```text
blueprint_save -> review_gate -> blueprint_get
```

Pass each returned `bpv1:` version to the next mutation. MCP approval never
transitions (`auto_promote:true` is refused): call `blueprint_transition` to move
`draft` to `planned`. CLI `wp review gate` promotes by default. Use global `wp blueprint ...` only for humans or when MCP is
unavailable; never route normal agent work through repo-local `./bin/wp`.

**When to create** (same threshold as this rule — "non-trivial"):

- **Claude Code (plan mode):** the moment the plan is approved and _before_
  calling `ExitPlanMode` or making the first `Edit`/`Write` call, run the full
  gate below (worktree → blueprint → verification). The blueprint is the handoff
  record; the plan is ephemeral.
- **All other CLIs (Codex, OpenCode, etc.):** run the full gate before
  the first `Edit`/`Write` tool call for the task.

### The gate is: blueprint owner → review → verification

A non-trivial change is isolated from the first keystroke. Do all three before
the first implementation edit, in this order:

1. **Create the draft with `blueprint_save`** (local SQLite + SyncV3):
   already exists, and **refuse** to provision a missing one, because Git hooks,
   dependency hydration, and `worktree.setup` are repository-controlled
   execution that needs explicit consent. For a new slug the first call
   therefore fails, naming the slug and asking for
   `explicit execution consent`. Grant it once with global
   `wp worktree rebind <slug>`, then retry `blueprint_save` with the same
   `request_id`. From a primary-like checkout the retry routes onto the owner,
   writes there, and returns its `authoring_root` and version. Continue from
   that root. Never implement on `main`, in the primary checkout, or on an
   unrelated branch. `wp worktree rebind <slug>` is the **only** sanctioned way
   to create the owner: do not use `wp worktree new bp/<slug>` (it registers a
   generic worktree with no blueprint-slug binding, so it is not an
   authoritative owner and a later `blueprint_save` still refuses), and do
   not use `wp blueprint start <slug>` to bootstrap (it refuses unless the
   blueprint is already `planned`). The owner resolves
   deterministically to branch **`bp/<slug>`** at
   `~/.webpresso/worktrees/repos/<repo-id>/blueprints/<slug>/owner` (owners
   registered under the legacy `~/.agent/worktrees/` root still resolve during
   the transition) (do NOT hardcode the path; do NOT use the deprecated in-repo
   `_worktrees/` layout, raw
   `git worktree add`, or ad-hoc `fix/`/`feat/` branch names — they break the
   slug↔branch↔worktree mapping). One blueprint = one `bp/<slug>` branch = one
   owner worktree. The no-MCP fallback is global
   `wp blueprint new <title> --slug <slug>` after the same
   `wp worktree rebind <slug>` consent step; `--slug` pins the created slug
   to the rebound owner, and every entry point refuses a slug over 50
   characters instead of truncating it. Note that
   `wp blueprint start` only moves an already-`planned` blueprint onto its
   owner, so it cannot bootstrap a new one.
2. **Review the exact returned version with `review_gate`.** One invocation
   starts one selected reviewer stage. Approval does not promote (use
   `blueprint_transition`); stale content fails before provider work. If the host times out or reports a
   non-terminal state, poll the same exact call with `review_gate_wait`.
   Waiter timeout, waiter abort, contention, and cancellation are not review
   verdicts. `in_progress` means an active review gate is still observable;
   `not_found` means there is no active or terminal gate for that subject, so
   refresh state and start the gate again instead of waiting forever. Treat
   `APPROVE-WITH-NITS` as final for that subject: nits never gate and need no
   change. Record `review_dispositions` or a follow-up item; do not edit the
   plan to clear them — `blueprint_save` uses CAS (`base_head_id`) so concurrent edits never silently overwrite a
   current plan approval unless `discard_approval_reason` is `blocker-found`,
   `scope-change` or `execution-record`. Gate semantics are strict structured JSON, not
   Markdown verdict parsing: a provider must return one schema-valid review
   object; the gate derives approval from typed findings. Prior blockers use
   `review_dispositions` frontmatter with evidence, which is convergence
   metadata and does not itself force another review round.
3. **Inspect with `blueprint_get`, then run the relevant verification gates.**
   Use the returned version for later lifecycle mutations. Before completion,
   run blueprint lifecycle/strict audits and the narrowest repo checks that
   prove the implementation.

**Lifecycle-location enforcement (shipped):** pretool-guard denies implement-path
`Edit`/`Write`/`apply_patch` inside managed `bp/<slug>` worktrees until that
slug lives under a **planned|in-progress|completed** lifecycle folder (draft
existence or frontmatter alone is not enough). On managed `agent/*` worktrees,
implement-path edits require an explicit `bp/<slug>` branch binding — ambient
historical completed blueprints do not unlock source. Edits to markdown,
`blueprints/`, and `.changeset/` stay allowed so plan authoring is never
blocked. Scoped to managed worktrees only (never the primary checkout);
degrades to allow on git-resolution failure — ordering nudge, not a security
boundary.

**Not yet guard-enforced (residual):** causal plan-approval-before-first-implement
lineage in git history / review-events, and `EFFECTIVE_SHA` grandfathering. The
normative order above remains required; those checks are deferred follow-up.

Do **not** open a draft PR just to satisfy this pre-edit gate. A PR is a landing
or review surface, not a prerequisite for the first implementation commit. Open
or update a PR only when the user asks for one, branch policy requires one for
landing, or the task is ready for review. Never push directly to `main`; every
merge still lands via a PR with green CI. Skip the worktree/blueprint steps only
for the same trivial cases this rule already skips (typos, renames, one-line or
doc-only fixes).

### Ultragoal controller worktrees

Ultragoal and other multi-blueprint orchestration runs have an additional
origin/main discipline because controller and owner worktrees must share a
current base.

- Never run Ultragoal from the primary checkout, from `main`, from a detached
  checkout, or from a stale controller. Use the primary checkout only for
  setup-only commands such as `git fetch origin main`.
- Create the controller through `wp ultragoal new` / `worktree` from current
  `origin/main`. The no-MCP fallback is global `wp worktree new
bp/ultragoal-<slug> --base origin/main`.
- Create every managed blueprint from that controller through `blueprint_save`,
  not from the primary checkout; do not pre-create its `bp/<slug>` branch or
  mutate Ultragoal state there. Rebase stale owner worktrees before continuing.
- A final Ultragoal completion claim requires `$wp:verify`, green PR
  checks, merge, and the final Ultragoal checkpoint. Do not call the aggregate
  Codex goal complete or write the final checkpoint before the merge has landed.

Do not leave staged changes as the stop state. Staging is only an intermediate
step between editing and committing. After verification, commit task-owned
changes to the task branch and push the branch when credentials and branch
policy allow; do not create a draft PR unless explicitly requested or needed for
landing/review. If committing or pushing is blocked, keep unrelated files out of
the commit and report the exact blocker plus the exact `git status --short
--branch` output; never present staged, uncommitted, unpushed, or unmerged work
as finished.

**Check for in-flight work FIRST — before the blueprint, not after.**

Blueprints only reveal duplicates that were themselves blueprinted. Another
session's work shows up as an **open PR** or a live branch, and parallel
sessions are the norm, so check first. A name is not a surface: carry `files`,
intersect the paths you are about to edit, and for every shared path compare
hunks _and_ exported signatures in ONE coordinate system — a parameter added,
reordered, or deleted on one side only is a hard conflict.

```bash
gh pr list --state open --limit 50 --json number,title,headRefName,files
git diff --unified=0 origin/main <their-ref> -- <shared-path>
git diff --unified=0 origin/main HEAD -- <shared-path>
git grep -nA25 "export .*function <name>" origin/main <their-ref> -- <shared-path>
```

Both diffs are anchored on `origin/main`, so their `-` ranges compare directly:
hunks on the same or adjacent lines of `<shared-path>` are one conflict, not a
path-level "disjoint". A fleet-wide `files` dump is ~300 KB; use `pr_status`
to scope it. Read the diff of anything that overlaps — land on top of it or pick
different work. Neither sees a branch with no PR — `fleet_status` does. An
empty `git diff <refA>:<path> <refB>:<path> --stat` means one branch wrote the
other's file — land one, close the other.

**When to skip:**

- Typos, renames, or one-line fixes (same skip condition as the rest of this
  rule).
- Doc-only changes with no source edits.
- An in-progress or planned blueprint already tracks this exact change — update
  it instead of creating a duplicate.

## Promotion gate: `draft` → `planned` needs a provenance-backed reviewer mix

A blueprint lives in local SQLite (`~/.webpresso/blueprints.db`), syncs via SyncV3 (`wp login && wp blueprint sync`), and links to PRs via `Blueprint: <slug>`, and may
not be promoted from `draft/` to `planned/` until it has **1 provenance-backed
approval from a Tier-1 provider (`claude`, `codex`, `opencode`, or `antigravity`) or an OpenCode-Go model** on the current content.
Legacy flat blueprints (`blueprints/<status>/<slug>.md`) remain readable and
lifecycle-valid, but they have no sibling review authority. There is no MCP
canonicalization tool; humans or MCP-unavailable hosts may use the global
CLI-only recovery command `wp blueprint canonicalize <slug>` before recording
review ledgers, artifacts, Ultragoal events, or approval frontmatter.

- **Promotion Gates row rules** — the target is in the reviewed tree, and the
  command resolves in the harness — are stated in `promotion-gate-rows.md`.
- **Gate input = committed in-folder review authority.** The only path for new
  blueprints is a content-addressed v2 `review-events.jsonl` event produced by
  the plan-only `review_gate` MCP tool. Humans or MCP-unavailable hosts may
  use global `wp review gate` as its compatibility fallback. Blueprint state lives in SQLite — never hand-edit legacy markdown files.
  frontmatter `approvals:` backed by a matching committed `reviews.md` structured
  entry and separate tracked artifact — **carries no content binding** (it never
  reads or hashes the blueprint body), so it is accepted only for blueprints
  grandfathered at `LEGACY_APPROVAL_LEG_ANCHOR_COMMIT`. On any blueprint created
  after that anchor, a frontmatter `approvals:` entry does not satisfy the gate no
  matter which reviewer it names; the audit says so explicitly rather than
  reporting a bare "0 approvals". The markdown `## Approvals` checklist is only a
  human-readable mirror.
- **Durable record = committed in-folder review history.** V2 events bind the
  verdict to the reviewed subject digest and artifact hash. Legacy frontmatter
  entries count only with matching `wp:review-entry` provenance and a tracked
  transcript/artifact. Editing frontmatter alone or adding an unbacked summary
  fails the gate.
- **`.webpresso` review state is a derived, gitignored cache**; committed
  in-folder review history is authoritative. The tracked `secrets.config.json`
  contains schema metadata, never secrets. Ignore `.webpresso/*` and re-include
  that file: ignoring the directory itself defeats re-inclusion. Verify with
  `wp audit gitignore-agent-surfaces`.
- "Distinct OpenCode-Go" = distinct model reviewer enum values (`deepseek`, `glm`,
  `hy3`, `kimi`, `mimo`, `minimax`, `qwen`) — not the same model twice. A single
  provenance-backed `claude` or `codex` approval also satisfies the gate.
  Enforced by `wp audit blueprint-lifecycle`, the promotion command, and
  changed-completed blueprint CI audits.
- **Recording a review entry**: use `wp blueprint review-log` for
  `reject`/`no-verdict` entries — it writes the artifact and the
  matching `reviews.md` structured entry in one call (plus the `approvals:`
  frontmatter entry for attribution). No review-logging surface records an
  approval: only a converged `review_gate` run (ledger-backed, no frontmatter
  at all) satisfies the promotion gate, and hand-authored `approvals:`
  frontmatter is not an option on a post-anchor blueprint. It is **not** the
  same as `wp review log`, which writes only the machine ledger
  (`review-events.jsonl`) and requires `--provider`. Direct `Write`/`Edit` of
  `reviews.md` or `review-events.jsonl` (the ledger authority files) is denied
  by pretool-guard and redirected to `wp blueprint review-log`; a
  `review-artifacts/*` file stays plain-Write-accessible (supporting evidence
  text, not parsed as approval data) — and hand-editing `_overview.md`
  frontmatter directly is denied too (routes to
  `blueprint_save`/`blueprint_transition`).
- **`wp review disposition` is CLI-only** (no approval, no promotion gate).
- **Retry interrupted or structurally failed gates with the same immutable
  target.** The MCP plan gate has no resume field; humans or MCP-unavailable
  hosts may `wp review gate ... --resume <gate-id>`. Aborted, timed-out, incomplete,
  and protocol/transport failures append a new attempt with distinct ledger and
  artifact identities; an orphan artifact from a
  killed writer is never overwritten. A complete content rejection is terminal
  for that unchanged target, while active provider limits/unavailability remain
  suppressed until their recorded retry window permits another attempt.
- **The gate counts rounds per slug and purpose.** Approve, approve-with-nits
  and reject each spend one round; no-verdict spends none. Editing subject
  bytes renews no budget. `src/review/budgets.ts` owns the eight-round soft
  base (progress lane: `land-policy.md`). Once allowance is spent, a corrected subject with explicit provider
  and model may open one extra lane: five formal rounds, five attempts that
  reach a verdict/unproven outcome, and five provider-failure dispatches apart.
  The first grant records the historical opener. Each NEW attempt may select
  another reviewer within that original allowance; recovery freezes the
  reserved provider/model, effort and reason. `wp review budget` / `review_budget`
  report remaining capacity. Plan and delivery have separate budgets;
  delivery uses the source-scoped envelope below.
- **Exhaustion returns a decision packet, not another rejected subject.** At
  the round limit the gate returns the open blockers, the no-verdict count,
  and a runnable extra-lane command while that one lane remains available.
  Once it and the progress lane are spent this blueprint's lineage is terminal: no gate call on the
  slug reopens it, whatever the subject; re-plan the narrowed scope as a new
  blueprint with its own plan review. A new slug carrying the same scope to
  evade the cap stays forbidden, as do bypasses, resets and retries; see
  `land-policy.md` § Delivery reject stop.
- **Delivery subject is the source-scoped diff envelope `wp-git-source-v5`,
  never the whole tree.** It hashes only the diff over
  `merge-base(base_ref, authority_ref)..authority_ref`, excluding non-source
  paths via the `src/review/source-scope.ts` SSOT; bookkeeping commits keep
  it. After a `main` merge the latest approval counts only if
  `src/review/approval-carry.ts` recomputes merge-ort(M0, M1, approved head)
  conflict-free on source paths and the head equals it there. Any other
  source change mints a new subject. The gate also refuses to invoke a
  provider without a current `wp ci-preflight` receipt for the exact authority
  commit, and writes rejection snapshots to `.webpresso/review-snapshots/`
  (diagnostic-only; authority is the committed `review-events.jsonl` ledger).
- **`provider-event-too-large` means one captured provider JSON event exceeded
  the bounded event limit; it is not a reviewer verdict.** Keep the bound and
  stop the invocation. A later explicit invocation may resume the same gate id
  with a different provider/model, since the same one is likely to reproduce the
  structural failure; the CLI prints that resume command and preserves the id.

**A new review subject scheme lands its trusted reader first.** PR Policy
validates a branch ledger with the code at the pull request BASE
(`.github/workflows/pr-policy.yml` checks out `base.sha`, then runs
`wp audit risk-review-coverage` from it), so the reader for a new scheme —
schema acceptance plus whatever equivalence the policy reader needs — must be on
`main` BEFORE any branch records an event under it; otherwise the trusted parse
throws on that line and no approval on the branch is evaluated at all. Incident:
PR #1805's `wp-git-source-v5` approval, unlandable until
`verify-successor-scheme-approvals` shipped that reader.

## Primary-on-main discipline

Primary checkouts under `~/repos/*` stay on `main` and are never worked on
directly — all work happens in a `bp/<slug>` worktree (above). The pretool-guard
hook enforces this on two legs.

**Git mutations.** Mutating Git operations (`commit`, branch-switching
`checkout`/`switch`, branch create/copy/move/reset) are blocked when the
effective cwd resolves to a primary checkout. Effective cwd means the tool cwd
after simple success-gated `cd`/`pushd` chains and cumulative `git -C`, or the
host's Bash `tool_input.workdir`/`cwd` when it exposes one. Prefer explicit
`git -C <worktree>` or `cd <worktree> && ...` for cross-worktree Git commands.

**File authoring.** `Write`/`Edit`/`MultiEdit`, `apply_patch` bodies, and Bash
writes whose target resolves inside a primary-like checkout are refused with the
`wp worktree rebind <slug>` recovery; only the gitignored machine sinks
(`.webpresso/`, `node_modules/`, `dist/`, `coverage/`, `playwright-report/`,
`test-results/`, `.cache/`) stay writable, while `blueprints/` and
`docs/research/` keep their lifecycle message. Dirt-removing commands
(`git restore`, `git checkout -- <path>`, `git stash push`) stay allowed.

**The bound.** A target named only inside an executed program — an interpreter
`-c` payload, a build tool, a by-name script — is outside the hook, and
enumerating programs does not converge. This is a routing nudge, not a sandbox;
the clean-tree gates (`wp ci-preflight`, `wp worktree merge-cleanup`) are the
backstop. Direct shell/git outside the agent can also bypass the hook; bypass
(`WORKTREE_DISCIPLINE_SKIP=1`) is for diagnosed tooling bugs only.

## Complete the blueprint IN the landing PR, before merge

Completion uses task state, canonical passing evidence, and applicable review
and deferred gates. Narrative headings and subsection content are optional.
To record optional facts, use `blueprint_finalize` with `completion_summary` or
`wp blueprint finalize --completion-summary-file`. Inputs are validated before
mutation; substantive or unowned prose is preserved. Facts-only `blueprint_save`
updates an existing writer-owned report with the current `bpv1 expected_version`.

Transition the blueprint out of `in-progress/` **as part of the landing PR
itself** — never as a post-merge step. When the work is done, `git mv` the
folder to `blueprints/completed/` and set frontmatter `status: completed` in the
same PR that ships the code.

**Why this is mandatory:** an `in-progress` blueprint carries a machine-local
`worktree_owner_id` bound to committed frontmatter, and that binding check is
gated to `status: in-progress` and never runs in CI — so a local pass does not
predict a fresh clone. What fails in CI is `wp audit blueprint-pr-coverage`, which
refuses any non-doc PR leaving a changed blueprint in an **active** lifecycle.
Moving the folder to `completed` is what makes it CI-clean; you do **not** need
to strip `worktree_owner_id`/`worktree_owner_branch` (leave the provenance).

**Local pre-push check:** the local lifecycle audit runs the same binding check
against your machine's registry, so it passes; coverage is what fails. Before
opening or updating the PR, run `wp ci-preflight`, then
`wp audit blueprint-pr-coverage --base origin/main` — the authority, which
excludes deleted entries.

If the work genuinely is not done and the PR is an intermediate checkpoint, keep
the blueprint out of the PR entirely — `parked` is **not** an exemption; it is one
of the active lifecycles the coverage gate refuses.

**Correcting a completed/archived blueprint after the fact:** never hand-edit
`_overview.md` inside `blueprints/completed/<slug>/` or
`blueprints/archived/<slug>/` — its review approval binds to a digest of the
whole folder, so any in-place edit invalidates it. Use `blueprint_errata` to
append a dated, attributed correction to `blueprints/errata/<slug>.md` instead;
it lives outside the folder root and is excluded from the review-subject
digest. Not invisible to review, though: the delivery gate reads it at the
reviewed SHA and supplies that text to the reviewer as evidence, stating that
where the companion contradicts the sealed body the companion governs — so a
finding whose only remedy is an edit to the sealed artifact is not actionable.

## On merge: clean up + resync

**Landing-complete bar (when agents may claim done):** SSOT is
`catalog/agent/rules/land-policy.md` § After merge — merge green is not enough;
managed-worktree lands require `merge-cleanup`, then an MCP reconnect when
loaded source is stale. Managed source-authoritative hook/control commands do
not require a runtime rebuild. Prefer structured `nextAction` from
`pr_merge` and from `worktree` merge-cleanup when present.

When a blueprint's PR merges: `pr_merge` automatically attempts the local
cleanup when invoked from a registered managed owner. If the merge used another
surface, or the automatic attempt is refused, delete the remote branch
(CI-feasible) and **locally** remove the worktree plus fast-forward the primary
checkout with the single safe retry command:

```bash
cd <primary-checkout> && wp worktree merge-cleanup <merged-worktree-or-branch> --base origin/main
```

`wp worktree merge-cleanup` is the authoritative cleanup: it refuses dirty
targets or primaries, locked or unmanaged worktrees, and the current/main
checkout. CI only deletes the remote branch. Leave no stale worktrees or
registrations. Do not claim landing complete until cleanup succeeds or is
recorded as a blocker with evidence (see land-policy § After merge).

**Owner dirt precondition:** the owner worktree must have empty
`git status --porcelain` before merge-cleanup. If you ran `wp blueprint new` and
left `blueprints/draft/<slug>/` uncommitted (or staged only), either:

1. **Land the draft** — include `blueprints/draft/<slug>/` (and complete the
   lifecycle) in the PR, or
2. **Abandon the scaffold** — humans or MCP-unavailable hosts may use the
   CLI-only global command `wp blueprint abandon <slug> --confirm` (preview
   without `--confirm`), then re-run merge-cleanup.

`Blueprint-exempt` is for work that **never created a blueprint**. Do not
scaffold a draft only to exempt it. For multi-file exempt follow-ups, use a
**non-`bp/`** worktree prefix (`exempt/<name>` or `chore/<name>`) via
`wp worktree new` — never `bp/<slug>`, which pre-claims the owner branch and
collides with `wp blueprint start`.

`--switch-primary` (the current flag name; `--stash-primary` is a deprecated
alias that no longer stashes) is **not** a way to preserve primary state. A
**dirty** primary always refuses merge-cleanup, naming the offending files; the
flag bypasses only the other refusal — a **clean** primary on the wrong branch,
which it switches before the same remove + fast-forward. Commit uncommitted
primary work, or `wp blueprint abandon <slug> --confirm` first.

## PR-level blueprint coverage gate

Pull requests are checked by `wp audit blueprint-pr-coverage` in CI. The PR
gate is deliberately stricter and easier to inspect than the local
pre-implementation judgment:

- PRs whose changed files are **all `*.md`** are exempt.
- Dependency-only PRs are exempt when every changed file is a recognized
  dependency update file, regardless of PR author. This includes package
  manifests, lockfiles, and GitHub Actions workflow files.
- Any other PR with at least one non-`*.md` changed file must change at least one
  terminal blueprint at `blueprints/completed/<slug>/_overview.md` (or the legacy
  flat `blueprints/completed/<slug>.md`). A changed blueprint left under `draft`,
  `planned`, `in-progress`, or `parked` does not satisfy the landing gate — and a
  PR may not leave **any** changed blueprint in an active lifecycle (parent-roadmap
  program trackers are the one exception).
- The branch form selects how the owner is resolved, not whether coverage is
  required:
  - On the owner form `bp/<slug>` the binding is **exact** — that specific slug
    must land completed in this PR. This is the normal single-blueprint lane and
    the form `blueprint_save` routes onto.
  - On any other branch form (`fix/`, `chore/`, `exempt/`, `delivery/`) the owner
    set is derived from the completed overviews the PR actually changes. Use this
    for a PR that lands several finished blueprints at once, where no single
    branch name can name them all.
- Truly trivial non-`*.md` PRs that need no blueprint at all may use an explicit
  commit-message trailer: `Blueprint-exempt: <reason>`. This is checked before any
  branch-form logic, so `fix/<name>` is a valid branch for genuinely
  blueprint-free work.

The exemption trailer is intentionally git-inspectable and must include a real
reason. Do not use it for features, behavioral fixes, refactors, security, CI, or
generated-code changes, manual dependency changes, or anything that would benefit
from task/evidence tracking. Dependabot and human dependency-only PRs rely on the
automatic exemption instead of fake blueprint churn. If an exempt branch starts
trivial and grows, add or update a blueprint before opening the PR.

CI passes both the PR base SHA and `${{ github.head_ref }}` explicitly. Local
pre-push execution may derive the current branch. Missing Git history, an
unresolvable base, a detached non-exempt head, or a failed diff is a blocking
audit failure rather than warning-only success.

**Why:** Plans disappear when context resets or is compacted; blueprints persist,
accumulate verification evidence, and are auditable via `audit`. A plan without a
blueprint evaporates at the next `/clear`.

Use `blueprint_save` with the current `head_id` to
save truthful non-ready active-plan corrections, preserving owner and evidence.
Substantive corrections invalidate approval; audit, review, promotion, completion
and delivery remain strict. Saving does not authorize implementation.
