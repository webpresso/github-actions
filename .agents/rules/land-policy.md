---
trigger: glob
globs: >-
  catalog/agent/rules/**,catalog/agent/skills/verify/**,src/review/sensitive-review-policy.ts,.github/workflows/pr-policy.yml
---
# Land policy

Near-100% land bar for agents. **Land language is not a merge shortcut.**
Classify risk, run gates, emit dual labels. Never invent a land-now skip.

SSOT for machine risk classification:

- `src/review/sensitive-review-policy.ts` → `evaluateSensitiveReviewPolicy`
- CI: `.github/workflows/pr-policy.yml` → `risk-review-coverage` audit

## MCP land-tool code identity

`pr_status` / `pr_merge` / `pr_wait` evaluate GitHub PR state
in-process. When a monorepo cwd must use its own tip, `CWD_TIP` marks the result
and the checkout's `bin/wp` is not spawned. An intentional cross-checkout is the wire-compatible
combination `status: current`, `evaluationMode: cwd_tip`; a successful result
emits no restart instruction. `restart_required` and
`runtime-restart-required` are reserved for genuine same-tree process/binary
staleness. Quality tools refuse known stale or cross-checkout execution before running
checks and provide checkout-local recovery. The runtime disclosure retains
`runtime-cross-checkout-result` for cross-checkout routing. Tip-eval
failure is fail-closed and its recovery command preserves the PR selector and
any expected-head authority. Prefer **restarting the agent MCP session** after
landing same-tree evaluator changes so tools return to in-process efficiency.
Doctor `runtime-staleness` covers fleet process age; see
`src/mcp/tools/_pr-readiness-runtime.ts`.

`pr_merge` always evaluates readiness against its validated
`expected_head_sha`, even when the clean execution checkout has a different
HEAD. `pr_status` and `wp pr status --expected-head-sha <sha>` expose the
same optional authority; omission preserves worktree-HEAD behavior, and
`pr_wait` accepts the same optional `expected_head_sha`. `context.git.head`
always reports the real checkout, while `context.pr.readinessAuthority` reports
the commit and authority source used for PR comparison. The full PR-head object
must already exist in the local Git object store for human-PR blueprint review
evidence: status does not fetch, hydrate, execute, or create a checkout for PR
bytes, and a missing object remains a fail-closed `blueprint-unknown` refusal.

`main` lands through the Mergify merge queue; see
[§ Landing on `main`](#landing-on-main-the-mergify-merge-queue). A PR refused as
BEHIND is not a reason to fold in a loop. `pr_merge`'s opt-in `updateBranch`
(`wp pr merge --update-branch`, contract in `src/mcp/tools/pr-merge.ts`) is a
fallback for when the queue is paused or unavailable: each fold costs one
additional CI matrix, and `main` can move again before it finishes. Never
hand-fold and re-merge without re-pinning the head.

## Landing on `main`: the Mergify merge queue

`main` lands only through the Mergify merge queue (`.mergify.yml`,
`docs/merge-queue.md`). For this repository, retain the **`merge-queue` label**
for intent and comment `@Mergifyio queue` for initial entry or reentry once the
PR's own gates are satisfied (disclosure, owner blueprint, delivery review,
changeset). Do not arm GitHub auto-merge or merge by hand; this is not GitHub's
native merge queue. Read `docs/merge-queue.md` before landing, and check
`.mergify.yml` exists before assuming a direct merge is the only path.

- Label-driven auto-entry requires **activated Merge Protections**; configuration
  alone does not establish activation. With activation, final checks can trigger
  entry: label timing is not a one-shot event. See Mergify's
  [auto-merge](https://docs.mergify.com/merge-protections/auto-merge.md),
  [setup](https://docs.mergify.com/merge-protections/setup.md), and
  [queue command](https://docs.mergify.com/commands/queue.md) contracts. Do not
  change dashboard settings or protections to land a PR.
- The queue gates entry on `WP check` and `PR Policy`, tests the PR on a draft
  built on **current** `main`, and squash-merges it. That removes the
  BEHIND/fold/re-run race that a direct merge into a moving `main` has.
- Do not run `--update-branch` to chase `main` while a queue is available. It
  spends a full CI matrix per fold and can lose the race repeatedly.
- `wp pr merge`'s `queuePolicy: "direct"` default is not repository landing
  policy. Its `--queue-policy merge-queue` mode does not execute a merge: it
  verifies the Mergify configuration and integration, adds the `merge-queue`
  label, and reports `queue_requested` with admission and the merge still
  pending. Use it only as the request step of this repository's Mergify entry
  procedure above; requesting entry is not landing. A readiness preview does
  not authorize any mutation.
- A dequeued PR (failed checks, or at fault in a bisection) needs its cause
  fixed before using the same entry procedure above. `wp pr requeue` posts the
  reentry comment and refuses while the PR is not open, is a draft, already
  carries Mergify's `queued` label, or has a required check failing or cancelled.
  `@Mergifyio refresh` re-evaluates a stale status; it is not the queue command.
- Verify actual queue entry, not just the label or command acknowledgement.
  Then verify the landing postcondition: the PR is merged on `main`, or the
  queue's reason for holding it is read and acted on. Requesting entry is not
  landing.

Known failed required checks remain refused by default. Explicit
`prepareIntegration` (`--prepare-integration`) permits integration preparation
only with `updateBranch`, execution, exact head/base pins, agreeing BEHIND
observations and complete, consistent terminal failed-check evidence, with no
other readiness blockers. The tool independently checks the live base before
folding and retains the original head, pinned base, failed checks and runtime
disclosure. Preparation is not merge approval or proof that base changes fix a
failure: target-local preflight, publication custody, new-head CI and all ordinary
final review/readiness gates still apply. Preparation authority is consumed
before re-entry; continuation commands do not carry it forward.

For a newer source checkout operating on an older clean owner, launch `wp` from
the approved source checkout and pass `--cwd <owner>` explicitly. The launcher
selects implementation from its process working directory; the operation and
preflight remain target-local. Preserve runtime/source disclosure; do not use
launcher overrides or weaken identity checks.

## Land language

| User says                             | Agent does                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| merge it / land                       | Run land policy: classify → gates → dual labels. Never land-now skip invent.                                         |
| merge, skip review                    | Only if machine risk is **standard** AND a specific `Review-skip` reason; print dual labels. Forbidden on sensitive. |
| merge-ready / `/verify --merge-ready` | Full merge-ready: `risk-review-coverage` + delivery if sensitive + one outside voice unless standard + valid skip.   |

## Dual labels (always)

Every land / merge-ready claim must emit both:

| Label              | Values                                                                              |
| ------------------ | ----------------------------------------------------------------------------------- |
| **Product status** | `complete` \| `incomplete`                                                          |
| **Process status** | `outside-approved` \| `standard-skip` \| `sensitive-blocked` \| `delivery-approved` |

Examples:

- Standard risk, valid `Review-skip` → Product: complete; Process: standard-skip
- Standard risk, one outside voice → Product: complete; Process: outside-approved
- Sensitive risk, delivery lane satisfied → Product: complete; Process: delivery-approved
- Sensitive risk, missing delivery / owner → Product: incomplete; Process: sensitive-blocked

## Delivery vs outside voice (M7)

### Delivery review (sensitive only)

- Required when `evaluateSensitiveReviewPolicy` returns `riskLevel: "sensitive"`.
- Path: `risk-review-coverage` / `review_gate` (purpose delivery) / qualifying
  lane approvals bound to the current delivery subject (source-scoped diff
  envelope `wp-git-source-v5`; see `pre-implementation.md` § Promotion gate).
- **Gate once, at land — never speculatively earlier.** The delivery gate runs
  at the point the maintainer is actually landing, not before the work is
  done, and it refuses to invoke a provider without a current `wp ci-preflight`
  receipt for the exact authority commit. A qualifying approval on that
  source-scoped subject **survives** a
  bookkeeping-only commit, a merge from `main`, or a clean rebase, so landing
  never forces a redundant re-review of content that did not actually change.
- `Review-skip` is **FORBIDDEN** on sensitive PRs
  (`sensitive-review-skip-forbidden`).
- Sensitive also needs a **completed owner blueprint** in the PR (iron law:
  that owner must come from draft → plan approval → implement → delivery —
  not invent-after-code; see `pre-implementation.md` § Iron law)
  (`sensitive-no-completed-owner` otherwise).

### Delivery reject stop (all hosts)

- A formal delivery **reject** is a **terminal automated-review** result for the
  subject, not land-ready: Product `incomplete` / Process `sensitive-blocked`
  until a qualifying **approval**.
  Tech-debt alone never satisfies sensitive delivery policy.
- On reject: surface the machine `report_delivery_reject` next_action / bounded
  reject projection; free-triage blockers against blueprint non-goals (catalog
  duty to show the packet — the machine cannot prove chat visibility).
- Do not blindly re-invoke the rejected subject. Address its findings, then
  re-review the changed exact subject; each formal verdict counts one round
  toward the per-slug budget — see `pre-implementation.md` § Promotion
  gate for the soft base, the progress-evidence continuation beyond it under
  the absolute ceiling (`src/review/budgets.ts`), and the one bounded extra
  lane on an explicitly selected model. Once the ceiling or that lane is
  spent the lineage is terminal: re-plan the narrowed scope as a new blueprint
  with its own plan review. Machine
  enforcement does not link successor slugs; creating one to
  launder the budget remains procedurally forbidden. Keep recovery
  KISS/DRY/YAGNI: never use a same-scope successor slug, reset, retry scheme, or other
  bypass (host-agnostic MCP/CLI enforcement for Claude, Codex, OpenCode,
  etc.).
- Edit agent prose only under `catalog/agent/**`; never hand-fork skill bodies
  under host plugins.
- A re-invoked re-review round is not a fresh rediscovery pass — see
  `review-methodology-sota` Principle 5 (delta-anchored convergence).

### Outside voice (standard without skip)

- Standard-risk work without a valid `Review-skip` still needs **exactly one**
  sequential outside voice before claiming merge-ready: one `review_gate`
  delivery gate (directly or through a host skill: `claude` / `codex` /
  one OpenCode Go).
- The gate has one mode. Each newly executed provider review that reaches a
  verdict is one formal round of the slug's budget, and an approval is
  authority the moment it is recorded; an identical-subject call replays the
  recorded verdict without a new round. The one exception is a partial
  approval, withheld because adjudication is incomplete (not every prior
  finding was briefed, or a briefed prior claim was marked still-open
  without a matching finding): it grants no authority and spends no round.
  Read `review_budget` (or
  `wp review budget`) before spending one.
- Do **not** multi-swarm, rotate, or probe providers automatically. Two gates
  on the same subject cannot run concurrently (they claim the same active
  marker); serialize rather than treat contention as an error.

### Review-skip (standard only)

- Prefer:

  ```text
  Review-skip: SKIP standard-risk; <why ≥8 chars>
  ```

- Must be start-of-line `^Review-skip:` (PR description contract).
- Never authorizes a sensitive PR.

## L0 / L1 / L2 mapped to machine risk

| Human tier | Examples                                            | Machine risk (`evaluateSensitiveReviewPolicy`) |
| ---------- | --------------------------------------------------- | ---------------------------------------------- |
| **L0**     | Pure docs/research, trailers, markdown-only         | **standard** — skip OK if reason is specific   |
| **L1**     | Agent-facing doctor / MCP tools / gain CLI surfaces | After path expansion → **sensitive**           |
| **L2**     | Anything matching `SENSITIVE_PATH_RULES`            | **sensitive** — delivery required              |

The machine `sensitive` result is a procedural review-control classification
based on registered path/rule matches, not proof of customer impact or a
user-visible security change. Reports should state the exact matched path and
reason and describe the actual diff; do not infer impact from the label. Once
plan approval and user implementation authorization are in place, a path-only
match does not pause scoped implementation or refinement. Complete required
sensitive delivery review at land after the work is complete. This does not
override formal review rejects, tool/security refusals, failed checks, or other
task gates; completed-owner, no-`Review-skip`, CI, and Mergify requirements
remain mandatory.

L1 expansion covers (among other rules in SSOT):

- hook doctor surface (`src/hooks/doctor.ts`, `src/hooks/doctor.*`)
- MCP tools surface (`src/mcp/tools/**`)
- gain CLI surface (`src/cli/commands/gain/**`)

When in doubt, run classification against the immutable base/authority SHAs
rather than guessing from labels.

## Ship finished work

Committing, pushing and opening the PR for a finished change is the default,
not a question. When a task leaves a finished change (code, docs, planning,
rules) on a non-`main` branch or worktree, do all of this in the same turn:

1. Commit it on that branch, with the `Blueprint-exempt:` and
   `Changeset-exempt:` trailers when they apply.
2. Push the branch.
3. Open the PR, or update the one that exists, with the description contract
   filled in. The validator requires these five labels, each on its own line in
   the accepted `- <label>: <value>` form: `Execution model(s):`,
   `Planning/refinement model(s):`, `Review/verification model(s):`,
   `Review artifact/verdict:`, and `Session id:`. Name the model the gate
   actually selected when a gateway or alias map remapped the request — the
   route taken, not the requested name. Escapes replace the fields they cover
   and must sit at column 0: `Review-skip: SKIP <specific reason>` covers the
   review pair, `Session-skip: SKIP <specific reason>` covers the session id.
   Validate the body with `wp pr validate-description --body-file <file>` before
   publishing; a body that fails the contract fails Preflight and PR Policy.
4. Continue with § Land what you open.

**Publish through `wp pr upsert`** (`create` / `adopt` / `reconcile`), using its
structured description path to render and validate before mutation; use the
explicit candidate-repair path when adoption requires it. Body-only
`validate-description` probes are not publishing authority and never authorize
raw `gh` title/body writes. A green `wp ci-preflight` is not PR-body evidence.

Never end a turn asking "should I commit this?" or "want me to open a PR?". A
pushed branch and an open PR are reversible and wait for review; the question
only costs the user a round trip for an answer that is always yes. Ask only
before actions that leave the review loop or cannot be undone: production
deploys, publishing packages or releases, merging when the task did not
include landing, deleting data or branches you do not own, force-pushing a
shared branch, or spend the user has not approved. If the user said not to
commit or open a PR for this change, or the work is unfinished (a check you
could not fix, an open design question), report that and stop; that is a
status report, not a question about committing. Never commit on `main`: move
the change to a new branch first.

**Bootstrap the worktree before the first commit.** A worktree created outside
`wp worktree new` (a host-created worktree such as Claude Desktop's
`.claude/worktrees/*`, or a plain `git worktree add`) starts without
`node_modules`, and managed commit hooks crash on missing packages. Run
`wp worktree hydrate` first (it links the primary checkout's dependencies, and
SessionStart names it when it is needed), or the repo's setup line from
`AGENTS.md` (`vp install`, plus `wp run setup:agent` where the repo requires
it); `wp worktree new` hydrates dependencies itself. If a managed hook still fails, diagnose it and fix or
route the owning tool with a reproduction. Never commit with `--no-verify` or
`HUSKY=0`, and never hand-edit generated hook files to get past it.

## Land what you open

A pull request you opened is an obligation, not a deliverable. Do not end a
turn, hand off or report "done" with a PR of yours left open and unexplained:
an open PR is unfinished work, it goes stale as `main` moves, and the next
session has to rediscover it.

Before the last message of any turn that created, pushed to or touched a PR,
give every open PR you own exactly one disposition. Read it first with
`wp pr status --pr <number> --json` (and `gh pr list --author @me --state open`
for strays from earlier turns):

- **Ready** (`status: ready`): land it through the
  [canonical queue-entry procedure](#landing-on-main-the-mergify-merge-queue)
  when the user asked to merge, land
  or ship it, or when the task's own definition of done includes landing.
  Otherwise ask ONE question, whether to merge, with merge as the recommended
  answer. Committing, pushing and opening the PR are never that question
  (§ Ship finished work). "PR is open" is never an acceptable end state on its
  own.
- **Waiting or BEHIND**: do the next bounded step (`wp pr wait --once`) and
  resume. For BEHIND, queue the PR rather than folding `main` in repeatedly; the
  guarded `--update-branch --execute` fold is the fallback only when the queue
  is paused or unavailable. Do not leave it for the user to babysit.
- **Blocked by a gate**: name the gate and run the command that clears it
  (disclosure, owner blueprint, changeset, review). If clearing it needs an
  outside voice or other spend the user has not approved, say so in one line
  with the command and its cost, and ask.
- **No longer wanted**: close it with a reason and delete the branch.

**Split rather than strand.** The gates judge a whole PR, so one blocked part
strands the rest. A non-doc change needs a completed owner blueprint; a
`Blueprint-exempt:` trailer only waives a single trivial path
(`typo|rename|one-line|doc-only|dependabot`), and the rules reserve it for work
that never had a blueprint. A docs-only change needs neither a blueprint
conclusion nor a changeset. When a PR mixes the two and the code half cannot
clear its gates today, move the code to its own PR so the docs-and-planning
half lands now.

Never use `gh pr merge` or the web UI to skip these gates for a PR that
`wp pr merge` would refuse; the refusal list is the checklist.

## Merge-ready sequence

### Execution intent and bounded observation

- **A merge preview is not a merge.** CLI `wp pr merge` defaults to a dry run;
  MCP requires `execute:true`. Where the repository has a merge queue, use the
  [canonical queue-entry procedure](#landing-on-main-the-mergify-merge-queue);
  `wp pr merge --pr <number> --expected-head-sha <sha>` is the readiness
  preview. Only where no queue exists does a direct landing use `--execute`.
  Treat `passed:true` with operation `dry_run` as preconditions satisfied only.
  Verify `merged` / `already_merged` and the returned remote postcondition.
- **Observe once before waiting.** Prefer
  `wp pr wait --pr <number> --until checks-green --once` (MCP `once:true`), and
  `--until merged` when the PR is in the queue: `merged` is the only queue exit
  that is a landing. A `merge queue: checking #<pr> on main (<sha>)` draft
  batch appearing, disappearing, or being recreated is queue state, not a
  failure — the labels and the merged state are the evidence. The wait performs
  one bounded observation; `in_progress` is not a test failure.
  CLI exit 3 means the observation completed but the target remains pending;
  exit 0 means the requested target was reached, and exit 1 means failure or
  cancellation. Read `status`, `terminalReason`, `counts` and `details`, not
  substrings such as "green" from logs. Green checks alone do not prove merge
  readiness, and a waiter's own read error is not a red gate: confirm live
  state (`pr_status` / `gh pr view`) before reporting a failure.
- **Resume rather than spin.** Honor `pollAfterMs` and the returned
  `runId`/`nextAction`. Do useful independent work between observations. Do not
  wrap bounded waits in an unbounded shell loop or hold a foreground watch
  open indefinitely. Cursor identity refusal means refresh PR/head evidence.
  The ONE lawful composition for a long wait is re-invoking the SAME bounded
  waiter with its cursor (exit 3 = pending) and emitting only on a terminal
  change. A raw `gh`/`sleep` polling loop, a bespoke exit-code or string
  predicate over `gh` output, and a watcher that prints every tick are all
  forbidden — silence is the healthy state, and the typed waiter is the source
  of truth.
- **An absent MCP server is not a licence to hand-roll.** The `wp` MCP connector
  attaches at process spawn; after a compaction or respawn the tools can be
  missing from the surface while the CLI still carries the same bounded verbs.
  Use the projection — `wp pr wait`, `wp review gate --resume`,
  `wp ci-preflight` — with the documented `WP_MCP_UNAVAILABLE=1` escape where a
  guard redirects the CLI command. Report the absent connector as tooling
  friction; never replace the typed surface with `gh` polling.
- **Do not turn queueing into another matrix.** Queued/running counts describe
  reported check states, not runner capacity or full workflow coverage. If
  diagnosis is needed, inspect the exact run's jobs once for job status and
  runner assignment. Queued work alone does not justify a push, rebase, CI
  rerun or timeout increase.
- **Fold only at landing, as a fallback.** If a ready candidate is BEHIND and
  the queue is paused or unavailable, use the guarded `--update-branch --execute`
  path with the observed head. While the queue is available, use the
  [canonical queue-entry procedure](#landing-on-main-the-mergify-merge-queue)
  instead. A fold costs a CI matrix; consume its returned folded head and
  continuation instead of reimplementing fetch/merge/push/watch loops. If another
  lane owns shared files, coordinate before modifying them.
- **Reuse authority, refresh execution evidence.** A clean base integration or
  evidence-only commit may preserve source-subject approval. Ask the existing
  gate/status path to reuse that authority; do not request another reviewer
  merely because HEAD changed. Actual reviewed-source changes still need the
  qualifying gate, and the final clean commit needs current preflight evidence.

1. Local gates green (`wp ci-preflight` after final commit).
2. Classify with `risk-review-coverage` using immutable base SHA, authority SHA,
   and PR body.
3. If **sensitive**: complete owner blueprint + delivery to a **terminal**
   verdict that **satisfies** policy (an approval) — a
   reject is not land-ready; fix the reviewed subject before another gate. If
   the gate refuses a further round (no progress evidence, or the ceiling), select an explicit provider and model
   (any model, including one already used) for the one bounded, ledger-backed extra lane (`pre-implementation.md` § Promotion gate);
   no `Review-skip`. Once the ceiling or that lane is spent, this blueprint's review lineage
   is terminal: no gate call on its slug can reopen it, whatever the subject.
   Re-plan the narrowed scope as a new blueprint with its own plan review.
4. If **standard**: specific `Review-skip` **or** exactly one sequential
   outside voice (one delivery gate).
5. Emit dual product/process labels on every land claim.
6. Prefer local confirmation first (`ci-cost-local-first`); remote CI is
   confirmation, not the debugger.
7. **After merge (required for landing complete)** — see below. Merge green is
   not landing complete.

## After merge (landing-complete bar)

SSOT for when agents may claim a land finished. Operational refuse matrix for
`merge-cleanup` lives in `pre-implementation.md` § On merge; do not fork a
second complete checklist there.

1. **Worktree cleanup** when the land used a managed owner worktree (`bp/<slug>`
   under `~/.webpresso/worktrees/...`):
   - **Automatic path:** `pr_merge` invokes `worktree` merge-cleanup from
     the resolved primary checkout after `merged` / `already_merged`.
   - **Authoritative result:** structured `details.postMergeCleanup` from
     `pr_merge`; cleanup success means the owner checkout and registry entry
     were removed. A refused cleanup returns `passed:false` while preserving the
     remote merge result and includes a retry `details.nextAction`. The existing
     merge-cleanup policy for the associated local branch ref is unchanged.
   - CLI equivalent (from **primary** checkout) when the automatic attempt is
     refused or the merge used another surface:

     ```bash
     wp worktree merge-cleanup --cwd /absolute/repo/primary --path /absolute/repo/owner-worktree --base origin/<actual-PR-base>
     ```

     Use the PR's base branch (`main`, `develop`, `release/…`). Do **not**
     default to `origin/main` when the PR targeted another base. For cross-repo
     operations, `--cwd` must name that repository's primary and `--path` the
     absolute exact target in the same Git common directory. Common-directory
     refusals, precious ignored files, and dirty or foreign primaries are safety
     boundaries to preserve, not targets for force-removal; see
     [pre-implementation § On merge](pre-implementation.md#on-merge-clean-up--resync).

   - MCP: `worktree` with `action:"merge-cleanup"`,
     `cwd:"/absolute/repo/primary"`, `path:"/absolute/repo/owner-worktree"`,
     `baseRef:"origin/<actual-PR-base>"`, and `execute:true`, matching the CLI
     repository, exact target path, and PR base above.
   - Do **not** claim landing complete until cleanup succeeds or a blocker is
     recorded with evidence. Leaving the owner worktree is a land failure.

2. **Reconnect stale loaded source.** Managed app checkouts run hook/control
   policy from source and do not rebuild a runtime after merge. If MCP reports
   that its loaded server is behind HEAD, reconnect the Webpresso MCP server (or
   restart the host session) and rerun the reported check.

3. **Keep artifact construction explicit.** Runtime builds remain intentional
   release or compiled-parity operations. Packed/source-absent consumers repair
   or reinstall the shipped app artifact; they do not build this repository.
   Merge cleanup never builds automatically.

### CLI cleanup runtime identity

Before repeating a CLI cleanup refusal, check `command -v wp` and
`wp --version`: a checkout containing a landed fix does not prove that an
installed executable contains it. `--cwd` selects the operation's repository,
not the implementation bytes. For an authorized contributor source run, follow
[README Quick start](../../../README.md#quick-start): select an absolute
`WP_FORCE_JIT_PATH` **and** prepend its `bin` to PATH, then verify the reported
JIT revision and worktree. Compare the identical exact-target cleanup with
`--dry-run` once before executing the verified source lane. An environment hint
alone does not reroute an already-selected compiled executable.

Preserve source-side refusals, host isolation, dirty-tree checks, and WRITE-holder
protection. A PID or command name alone does not prove a WRITE hold: inspect the
actual target-bound descriptor/access/path evidence. Do not substitute timed
waits, process killing, broader exemptions, force-removal, or automatic rebuilds
for a runtime-identity check. Packed consumers repair/update their installed app;
contributor source recovery is not proof that the installed artifact is fixed.

## Related

- `ci-cost-local-first` — local-first gates before land claims
- `workflow-skills-routing` — routes land/merge and `/verify --merge-ready` here
- `catalog/agent/skills/verify/SKILL.md` Phase 6 — merge-ready outside gate
- `review-methodology-sota` — advisory severity vs delivery verdicts
- `pre-implementation.md` § On merge — merge-cleanup refuse matrix + command
