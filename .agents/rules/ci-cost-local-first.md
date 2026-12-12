---
trigger: glob
globs: .github/workflows/**,catalog/agent/**,AGENTS.md,.husky/**
---
# CI capacity and local gates

The repository's required CI runs on its own `cluster-10409-*` scale sets.
Use narrow local checks to catch failures quickly; run heavy full test and
test-typecheck work in CI so concurrent agents do not saturate this machine.
Cluster capacity remains finite, so diagnose a failed run before retrying it.

## Iron law

1. **Never open or update a PR you already know will fail** a locally-runnable
   gate (format, guardrails, lint, bounded affected typecheck/tests, PR body contract,
   changeset/blueprint trailers when applicable).
2. **Never use `git push --no-verify` / `HUSKY=0` / skip hooks** to “save
   time.” That only moves the failure to shared-cluster CI and trains a red-loop habit.
3. **Never re-run a failed CI job “to see if it flaked”** until you have a
   local reproduction or a concrete flake hypothesis with evidence. A shard
   that fails only on a measured overload timeout may be rerun once. **Never
   re-run a cancelled run or job without a new commit** unless step-conclusion
   triage found an infrastructure or measured-overload cause that has since been
   fixed or has recovered; then use the single recovery in the iteration loop
   below, once. A job cancelled by a superseding push, a peer or an owner reads
   `cancelled`: read step conclusions, not the job conclusion, and fix the
   failing step. A cancel made by a peer or an owner stays cancelled.
4. **Never add GitHub-hosted runners** (`ubuntu-latest`, `macos-*`,
   `windows-*`) on private-repo workflows except the **Release / npm OIDC
   publish** path (and release-native targets that truly need that OS). Default
   is one of the reviewed self-hosted **`cluster-10409-*`** scale sets.

## Local gate stack (must pass before push)

| When                            | Command / check                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every commit                    | Managed pre-commit (format + staged guardrails)                                                                                                                 |
| Every push                      | `wp ci-preflight` after the final commit certifies the repo's local policy stages; the app repo's `.husky/pre-push` validates the resulting exact-state receipt |
| Before PR open / body edit      | PR template fields filled; trailers exact (`Blueprint-exempt`, `Changeset-exempt`, `Review-skip` as **start-of-line** when used)                                |
| Before claim merge-ready        | `/verify <target>` then `/verify <target> --merge-ready` when landing                                                                                           |
| Before claim merge-ready / land | Follow `land-policy` (land language + dual product/process labels; classify → gates → no invented land-now skips)                                               |

`wp ci-preflight` is fail-fast and **branch-scoped**. Its default profile is
`local` (the cheap branch-scoped policy stages); use `--profile full` for
release/merge parity. Its policy stages are receipt-required. This repository
delegates typecheck, test typecheck, and the applicable blocking `full-scan-only`
guardrails audits through `webpresso/ci/local-preflight.json`; other `wp`
consumers retain the default plan:

1. `wp format --affected --branch --check` (format; local + full)
2. `wp audit guardrails --affected --branch` (guardrails; branch scope also runs the
   blocking audits the staged scope drops, minus the named exceptions — signal
   kinds, `test-smells`, `guidance-routing`, `worktree-main-ownership`,
   `blueprint-trust`'s removal rule, and
   the conditional `typed-protocol-vocabulary` scan (docs/audit-changed-only-matrix.md)
   — so it predicts CI's full guardrails run; local + full). The `local` profile
   also passes `--delegate-full-scan` with `delegateFullScanAudits`, so the
   reviewed blocking `full-scan-only` kinds run only in required CI's
   `wp audit guardrails --full` run; `--profile full` passes no flag and keeps
   them locally.
3. `wp audit test-smells` (test-smells; unscoped, a few seconds; full only)
4. `wp audit blueprint-hygiene` (blueprint-hygiene; local + full)
5. `wp audit host-substitution-risk` (host-substitution-risk; full only)
6. `wp audit changeset-required --affected --branch` (changeset; local + full)
7. `wp typecheck --affected --branch` (typecheck; **CI only in this repository**; full only)
8. `wp typecheck --tests` (typecheck-tests; full only)
9. `wp lint --affected --branch` (lint; local + full)
10. `wp rust-check --affected --branch` (rust; full only; a crate whose CI argv pins a
    target this host cannot execute — the Windows custodian's MSVC pin off
    Windows — delegates to required CI with an explicit line, cargo never
    spawned for it; host-executable pins keep the loud local failure)

Structural-guards and the sensitive-delivery-review warning are preflight-only
stages, not 1:1 mirrors of a named CI job; structural-guards is selected two
ways from `webpresso/ci/structural-guards.json`.

The structural-guards stage exists because `--affected` selects tests through
the import graph, and a guard that reads the repo tree off disk never imports
what it polices. Its manifest is read two ways:

- the `tests` list, run when the branch diff **added, renamed, copied, or
  grew** a file — a coarse signal about the tree's SHAPE;
- each `pathTriggers` entry, run when the diff **touches a matching path in
  any status**, including a modification, a deletion, and both sides of a
  rename.

Local admission is provenance-bounded. The `local` profile runs only the tests
owned by matching triggers. If the branch diff is unreadable or a changed path
is unowned, the manifest's `unprovenScope` decides: `"delegate"` (this
repository) keeps only the declared `runWhenDelegated` guards local and hands
the rest to required CI; the default `"refuse"` stops preflight before a child
runs. Neither silently expands to `tests`. `--profile full` is the explicit
broad escape and preserves the legacy unowned/unreadable selection. This bounds
scope, not wall clock: the exact-state receipt still requires completion, no
timeout is raised, and required CI remains the full matrix.

Local source changes also run a bounded `prequeue-tests` stage. A declared
shared-API change selects its curated consumer suite (`CROSS_CUTTING_TEST_DEPENDENTS`
in `src/test/mutation-scope.ts`); an unmatched source change selects the
existing D8-capped related-test closure; a missing declared consumer or an
unmeasurable closure refuses before spawn. It never runs the full suite, and
the receipt records the exact files so queue readiness can re-derive the
closure.

A green `WP check` is **admission**, not test coverage. `wp pr status` and
`wp pr merge` report a strict `Test coverage` verdict from the complete
expected matrix: a skipped, neutral, pending, failed, or missing shard is never
`full`. A merge-queue request with deferred/unverified coverage and source
changes requires a current local preflight receipt whose `prequeue-tests` files
match the re-derived closure; otherwise it fails closed with a coverage gap.
The queue draft remains the full CI backstop.

The second exists because the first cannot see an in-place edit: swap one
runner label in a workflow and insertions equal deletions, so nothing was
added, renamed, or grown, and the workflow guards that exist to police exactly
that edit never ran. `.github/workflows/**` maps to the workflow-shape suites
for that reason. Adding a shape suite without listing it fails
`src/build/ci-workflow-guard-manifest.test.ts`, which derives the set from the
tree.

**Preflight does not run the affected-test suite.** When a local test pass is
useful, run `wp test --affected --branch` or a smaller manually selected file
set. This repository refuses a degraded affected selection before it can widen
to the full local surface. Full tests, source typecheck, and test typecheck run
in required CI.

If a stage fails: **fix locally**, do not push. Reproduce with the printed
`wp …` line.

### Keep the iteration loop short

1. Select affected behavior tests once, including manifest/source-reading
   contract tests that an import graph cannot discover. Run those while editing;
   broaden only for a new failure, changed scope, or unresolved risk.
2. Batch related fixes and run the final local gate stack before publishing a
   candidate. Avoid one commit/push/review/full matrix per minor correction.
3. Use `wp pr wait --once` / `pr_wait` with `once:true` for agent observations.
   Resume its head-bound cursor after `pollAfterMs`; use the canonical landing
   sequence in `land-policy` rather than a custom watch/rebase loop.
4. Triage the first causal CI failure. Distinguish assertions/type errors from
   infrastructure failures, and distinguish dependent-job cancellation from a
   second defect. A queued job has not established a test-duration regression.
   Queueing is a capacity signal owned by the `CI capacity guard`: check
   `wp ci capacity status` (once available), and never re-run or push to
   unstick a queued run.
5. After correcting an evidenced infrastructure cause or observing recovery
   at the failed external boundary, choose recovery scope from the workflow's
   evidence contract. Normal CI requires all six observed-wall receipts from the same
   run attempt, so use one **Re-run all jobs** recovery; individual-job or
   failed-job reruns cannot restore that qualification. Retry individual failed
   jobs only in workflows without attempt-coupled evidence. A source fix
   requires a corrective push. Preserve valid review authority; these steps do
   not waive a gate.

Successful completion writes a worktree-scoped receipt bound to the clean
HEAD, selected base ref, and base SHA. Push that unchanged state. The pre-push
hook checks the receipt only; it must not rerun the suite after Git opens the
remote transport, because a long local gate can idle that connection until it
closes.

### Local receipt scope vs CI test authority

The pre-push receipt certifies the **executed local policy stages only**. The
**full test matrix is authoritative on the PR's required CI check ("WP
check")**, which runs on self-hosted home-cluster runners where marginal
compute cost is capacity-bounded, not per-minute billed (capacity is declared in
`src/ci/capacity/profile.ts` and guarded hourly) — not on paid GitHub-hosted minutes. This is
verified, not assumed: `main` branch protection requires exactly `["WP
check"]`, enforces on admins, and forbids force pushes and direct pushes to
`main`; that check's test job runs the full suite on every code-bearing PR (it
skips only for docs-only changes, fail-closed otherwise) and its aggregate
exits non-zero on any job failure or cancellation. And the runners are not this
machine: the registered inventory holds only ephemeral Actions-Runner-Controller
pods, with zero repo-level self-hosted runners.

Be precise about the one guarantee that does NOT hold: `WP check` is matched
by NAME, and a PR workflow can in principle emit a check run with that same
name. An attempt to close this (2026-08-15: pin `ci.app.yml` in org ruleset
20789895 alongside `pr-policy.yml`, the same mechanism that already protects
`PR Policy`) caused `ci.app.yml`'s very next run to fail to start at all
(`startup_failure`, zero jobs, under a distinct workflow_id) and was rolled
back within minutes — see tech-debt `h-055` for the incident record and why
this needs a safer reproduction before retrying. What protects the lane today
is defense in depth, not identity binding: impersonating `WP check` requires
adding or changing a workflow, and `.github/workflows/ci.app.yml` and
`pr-policy.yml` are registered sensitive review paths, so such a PR needs a
delivery review; the separately identity-bound `PR Policy` rule blocks it
independently. Do not cite `WP check` as tamper-proof.

**Motivating measurement (2026-08-14).** Across 12 real preflight run records
the affected-test stage was **90-99% of total preflight wall clock** (median
~96%), running 17-60 minutes. Across 97 run records everything else combined
measured **median 51s, p90 161s, max 341s** — a distribution that already
spans multi-session contention, so its upper tail is the contended case rather
than a quiet-box best case. The test stage was also the only load-sensitive
one: three runs were killed mid-stage under load averages 50-130, and every
one of those "failed" suites passed cleanly standalone — local resource
starvation, not a regression.

That is why the affected-test stage was **deleted rather than made advisory**: an advisory
stage still executes, so it would still occupy the machine for 17-60 minutes
and do nothing for the real constraint, which is CPU contention across
parallel agent sessions. Deleting it also kept the receipt contract intact —
nothing runs after publication, so "receipt current" still means "run
complete", and cancellation and worker-crash recovery keep their existing
semantics.

The debugging discipline below (reproduce locally, no blind CI reruns, no
timeout bumps) is unchanged. A push that clears the policy stages but carries
a real test regression is still caught before merge — by CI, at near-zero
marginal cost.

Keep three authorities distinct: functional review binds to the canonical
delivery-diff digest; `reviewedCommit` and `reviewedBaseCommit` are provenance
locators only; the clean-HEAD preflight receipt proves the exact execution
state and stays external to tracked review or task evidence. Lifecycle and
evidence commits may preserve functional approval, but they invalidate the
execution receipt and require a new preflight on the final clean commit.

### Bootstrap before preflight

Missing `node_modules` in a worktree → run `wp install` (or the repo’s setup),
then preflight. Use `vp install` only when `wp` has no equivalent. Do not push a
bare worktree “to let CI install.”

## Capacity model (private repos)

| Resource                       | Cost driver                              | Agent duty                                      |
| ------------------------------ | ---------------------------------------- | ----------------------------------------------- |
| Cluster-10409 CPU and memory   | Concurrent PR matrices and test shards   | Run heavy work there once; triage before reruns |
| GitHub-hosted `ubuntu-latest`  | Billable Actions minutes                 | Only release/OIDC publish unless proven needed  |
| GitHub `macos-*` / `windows-*` | ~10× Linux minutes                       | Release natives only; never default PR CI       |
| Actions artifacts / caches     | Storage quota; can block Release uploads | Prefer short retention; do not spam artifacts   |
| Failed CI loops                | Cluster contention and repeated attempts | Fix from logs locally before `gh run rerun`     |

The default self-hosted **`cluster-10409-*`** (home-cluster) scale sets have
near-zero marginal cost per job — they are not billed per minute the way
GitHub-hosted `ubuntu-latest`/`macos-*`/`windows-*` are. The enduring reason to
avoid drive-by full re-runs on home-cluster jobs is runner
**capacity/contention** on a fixed-size cluster shared across agents, not
per-minute billing.

Related: `ci-test-perf.md` (keep coverage; speed via workers/cache/shards — not
by skipping tests). Prefer measured sharding and capacity over raising
timeouts (`no-timeout-as-fix.md`).

## Workflow authoring (when you touch CI)

- Private non-release jobs must select a reviewed ARC size class:
  - `cluster-10409-small`: policy, drift, governance, cleanup, reaper,
    metadata detection, availability/risk gates, and aggregate `wp-check` jobs.
  - `cluster-10409-medium`: preflight, plan, quality, provenance, and
    generated-live-validation jobs.
  - `cluster-10409-large`: tests and matrices, native compilation, integration,
    browser/E2E, smokes, preview builds, package lanes, and any job not
    explicitly classified above.
  - `cluster-10409-dind`: only jobs that require the privileged Docker daemon.
- Moving a job to a larger or metered runner needs wall-time evidence that its
  reviewed class is insufficient **with** full coverage and workers (document why).
- Release publish job may use `ubuntu-latest` for npm trusted publishing /
  provenance. Session-memory / platform native matrices that require Darwin or
  Windows may use GH-hosted OS runners **only on the Release (publish=true)
  path**, never on ordinary PR CI.
- Path filters, `concurrency` cancel-in-progress, and change-scope skips are
  preferred over always-on heavy jobs.
- Do not add nightly/macOS “perf” jobs that run on every PR; keep them opt-in
  (`workflow_dispatch`, label, or schedule) and prefer Ubicloud for any check
  that is not Apple-signing/display-bound.

## PR governance without burning CI

These fail **before** expensive tests if you get them wrong — fix **before**
push/open:

- PR description AI/model disclosure + `Session id` (or `Session-skip`)
- `Review-skip: SKIP <reason>` must match `^Review-skip:` at **line start**
  (not nested under a bullet)
- `Blueprint-exempt:` / `Changeset-exempt:` in **commit message** and/or body
  when required (blueprint-pr-coverage reads **git trailers**, not only the PR body)
- Version Packages / bot CI: do not invent admin-merge; use the runbook
  (`docs/runbooks/version-packages-bot-ci.md` when present)

## Forbidden agent habits

- Push → watch red CI → tweak → push again (the “CI as unit test” loop)
- Broaden CI timeouts / disable flakes instead of root-cause fix
- Schedule or matrix-expand macOS/Windows for convenience
- Upload large artifacts every PR “for debugging”
- Claim “CI is green” from a partial check while WP check / required jobs pending
- Force-push past hooks to land red work for “later fix”

## Good loop

```text
edit → scoped lint/type/test → commit (hooks) → wp ci-preflight → push
→ open PR with complete body → watch CI once → fix root cause locally if red
```

When CI fails: download/read the failed job log, reproduce with the matching
local `wp` command, fix, preflight, push **one** corrective commit.

**A failing job does not cancel its siblings.** A red run shows the real
`failure` job; a `cancelled` job means a superseding push, a manual cancel or a
runner eviction. Do not re-run on an infrastructure guess — read the job whose
step concluded `failure` and its error. Full procedure:
[`wp-check-failure-triage`](./wp-check-failure-triage.md).

## Related

- `wp-check-failure-triage.md` — why `cancellation-only` is not "nothing failed"
- `docs/runbooks/changeset-required-step.md` — the Quality step named
  `Validate changeset package names` runs `wp audit changeset-required`, and
  its trailer must be in a commit message rather than the PR body
- `cmd-execution.md` — bookend QA; scoped commands in the middle
- `ci-test-perf.md` — parallelism and install cache
- `pre-implementation.md` — blueprint gates that only fail in CI if left open
- `hook-hot-path.md` — pre-push stays local and non-network
- `land-policy.md` — land language, dual labels, delivery vs outside voice
- CLI: `wp ci-preflight` (pre-push owner)
