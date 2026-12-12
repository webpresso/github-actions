---
description: Read the failing step, not the job conclusion
trigger: model_decision
---
# Read the failing step, not the job conclusion

When `WP check` fails, the reflex is to call it infrastructure — a runner
eviction, a flaky shard — and hit re-run. **That reading is wrong by default.**
A failing job no longer cancels its siblings, so the real failure shows as a
job concluding `failure` (or `timed_out`) next to jobs that finished normally;
`cancelled` jobs mean a superseding push or a manual cancel. Re-running a red
run without a new commit repeats the failure.

Read step conclusions, not job conclusions: the run's `failure` step is the
culprit whatever its job reads, including a tolerated `continue-on-error` step
inside a job that still passed (that one is not a culprit).

`classification: cancellation-only` means nothing failed and the run was
cancelled: a superseding push or a manual cancel. When a job also failed, the
aggregator prints the resolved culprit before it exits, so start there instead
of re-running.

## Triage order

**1. Read the single resolved `culprit:` line first.**

`WP check` publishes exactly ONE `culprit:` line when the payload supports one
cause, resolved causally from the workflow DAG. A downstream consequence — a
wall verifier that failed because the matrix aggregate was already cancelled, for
example — is discarded, never published as a co-equal culprit.

The line is a soft channel. When the locator was skipped, failed, or found no
single cause — or the run predates the line — the verdict prints only
`One or more required jobs failed or were cancelled.` **An absent line is not
evidence that no job failed**; fall through.

**2. When the output says `culprit-unresolved:`, read the named reason.**

The contract is "one culprit or one named reason", never a guess. Exactly one
appears:

- `no-genuine-failure-recorded` — the run is red but no job recorded a genuine
  failure. A genuine failure is a `failure`-concluded step inside a
  culprit-bearing job, or a job concluding `failure`/`timed_out`. A `cancelled`
  entry in the required-check list is a CASCADE and never a cause; a deliberate
  human cancellation also lands here. The two `check:` lines tell you how to
  confirm a superseding push before you believe it.
- `ambiguous-independent-failures` — two or more genuinely failed jobs with no
  dependency relation. The `reason-detail:` lines list the candidates. There is
  deliberately no alphabetical or positional ranking: open each candidate's log
  and fix the first one a real error appears in.
- `topology-unknown` — a genuine failure exists but the workflow topology could
  not place it: its reported name maps to no job in `ci.app.yml`, or the resolver
  had no topology. The `reason-detail:` lines list the candidates.

`could-not-determine: <fault>` is a fourth, DIFFERENT case: the resolver itself
faulted (configuration, transport, deadline, HTTP, malformed response). It does
not mean "no culprit"; use the query below.

**3. Fall back to the step-conclusion query for the unresolved cases.**

Look at STEP conclusions, not job ones. The job that actually failed carries a
step whose `conclusion` is `failure`; a job cancelled by a superseding push or a
manual cancel has no failed step:

```bash
gh api "repos/<owner>/<repo>/actions/runs/<run-id>/jobs?per_page=100" \
  --jq '.jobs[]
        | select(.conclusion=="failure" or .conclusion=="timed_out" or .conclusion=="cancelled")
        | {job:.name, failed_steps:[.steps[]|select(.conclusion=="failure")|.name]}
        | select(.failed_steps|length>0)
        | "\(.job) -> \(.failed_steps|join(", "))"'
```

Empty output means no job recorded a failed step — only then consider a
genuine superseding run (below).

**4. Read that job's log for the real error.**

```bash
gh api repos/<owner>/<repo>/actions/jobs/<culprit-id>/logs
```

Grep it for `error[`, `##[error]`, `exit code 1`, `FAIL `, or `Format issues
found`. Use this endpoint, which works mid-run; `gh run view --log-failed`
returns empty until the run fully completes, and parsing that empty output
yields a confident, meaningless "no failures".

**5. Fix the cause locally, then push one corrective commit.**

## Re-running: pick the right verb

`rerun-failed-jobs` re-runs the jobs that concluded `failure` plus the
aggregator, and repeats a real failure identically. Fix the source locally and
push. Use it only for an evidenced flake (a runner lost mid-job, a network
fault in a download step). When the observed-wall receipts are involved, use one
whole-run `POST .../actions/runs/<id>/rerun` instead — all six receipts must
come from the same attempt.

## When it really _is_ a superseding run

Both should hold before you claim it: the run's `head_sha` is **not** the
PR's current `headRefOid`, and a newer run exists for the same branch. Pushing to `main`
supersedes in-flight runs on open PRs, so serialize landings.

## Why this rule exists

One session read `classification: cancellation-only` on three PRs, concluded
infrastructure each time, and re-ran blind. The causes were a `wp format
--check` failure, the same failure again, and a `lifecycle-lock` timeout. PR
#1572 was re-run twice; the step-conclusion query named the culprit immediately,
and its log carried `error[E0433]`, a genuine breaking change. The
cancellations were a consequence of the run already failing: a canceller then
stopped a failed run's siblings, and that canceller has since been deleted, so a
failure now shows directly. The step-conclusion query still names the culprit.

Related: `ci-cost-local-first.md` (CI is not the first debugger),
`no-timeout-as-fix.md` (a timeout is the alarm), `evidence-discipline.md`.
