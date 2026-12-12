---
trigger: glob
globs: src/hooks/**,src/ultragoal/**,blueprints/**,catalog/agent/**
---
# Execution boundaries for non-frontier models

Prose instructions alone do not keep execution-tier models (such as DeepSeek,
GLM, Gemini 4 Hydrogen, and similar non-frontier models) inside task file scope,
away from hook or sandbox bypasses, or out of repeated-denial retry loops.
**Boundaries that matter must be enforced mechanically at `PreToolUse` and in
the worker harness — never left as prose-only walls.**

Companion rules (not restated here): `mcp-redirect-truthful-routing.md` for the
`WP_MCP_UNAVAILABLE=1` escape contract, `parallel-orchestration-quota.md` and
`model-effort-allocation.md` for tier selection and delegation, and
`evidence-discipline.md` for proof standards.

## Mechanically enforced walls

Every wall below fails closed on boundary violations while keeping the normal
allow path free of extra disk I/O or cold-start regressions:

- **Task and worktree scope (`GUARD_TASK_SCOPE`,
  `src/hooks/pretool-guard/validators/task-scope.ts`):** enforces
  `ExecutableTaskContract` (`UG_WORKTREE` + `UG_TASK_PATH`) from turn 1 (O(1)
  pass with zero disk I/O when both are unset; fails closed on missing or
  invalid `UG_WORKTREE`, or unreadable, >1 MiB, or malformed `UG_TASK_PATH`).
  Targets resolve via nearest existing ancestor `realpathSync` plus normalized
  remaining segments so non-existent `Create` targets resolve cleanly while
  symlink escapes and `..` traversal outside `UG_WORKTREE` fail closed.
  - _File mutations_ (`Write`, `Edit`, `MultiEdit`, `write_file`, `edit_file`,
    `apply_patch`): blocks targets outside `UG_WORKTREE`, all writes when
    `controllerOnly` is true, writes targeting `Delete` entries, and
    repo-relative paths absent from `contract.files`.
  - _Sibling-checkout reads_ (`Read`, `Grep`, `Glob`, `read_file`, `view_file`):
    blocks reads targeting other managed worktrees or primary `~/repos/*`
    checkouts outside `UG_WORKTREE`, while allowing `UG_WORKTREE`,
    `UG_TASK_PATH`, `node_modules`, temp directories, and system files.
  - _Bash scope and in-place mutators:_ blocks explicit `cd`, `pushd`, and
    `git -C` targeting sibling checkouts outside `UG_WORKTREE`, shell redirects
    and `tee` writes (`collectWriteTargets`), and in-place mutators (`sed -i` /
    `--in-place`, `perl -i` / `-pi`, `cp` destination, `mv` source and
    destination, `rm` / `unlink`, `truncate`, `dd of=`, `touch`) outside
    `contract.files` or `UG_WORKTREE`. Allows `/dev/null` and temp directories,
    and permits `Delete` contract entries only for `rm`, `unlink`, and `mv`
    source.
- **Hook-bypass and review-sandbox ban (`GIT_HOOK_BYPASS_KIND`,
  `src/hooks/pretool-guard/validators/dangerous-commands.ts`):** blocks
  `--no-verify` on `git commit`, `merge`, `cherry-pick`, `am`, `revert`, and
  `push`; blocks `-n` and bundled short flags containing `n` strictly on
  `git commit` and `git am` (preserving `git merge -n`, `git cherry-pick -n`,
  `git revert -n`, and `git push -n`); blocks unquoted token-level `HUSKY=0` and
  truthy `WP_REVIEW_UNSANDBOXED_GATES` (inline env prefix, `env`, or `export`);
  and blocks mutating `git -c core.hooksPath=...` and mutating
  `git config ... core.hooksPath ...` writes while preserving read-only
  `git -c core.hooksPath=/dev/null ls-files`, `git config --get core.hooksPath`,
  and inert commit messages or heredocs.
- **Shell blueprint-write ban (`validateBlueprintShellWrite`,
  `src/hooks/pretool-guard/validators/dangerous-commands.ts`):** blocks Bash
  redirections and `tee` writes targeting canonical blueprint overviews
  (SQLite blueprint store) and review events,
  closing the gap around Edit/Write-only `validateBlueprint` and routing
  mutations to `blueprint_save` or `blueprint_transition`.
- **Sleep-polling ban and clean MCP projection (`GUARD_MANUAL_PR_WAIT`,
  `src/hooks/pretool-guard/dev-routing.ts`; `stripProjectionShellSuffix`,
  `src/hooks/pretool-guard/mcp-command-routes.ts`):** blocks path- and
  wrapper-qualified sleep (`/bin/sleep`, `/usr/bin/sleep`, `command sleep`,
  `env sleep`) and `for`/`while`/`until` polling loops paired with `gh pr`,
  `gh run`, `gh api`, `wp pr`, `wp review`, or `wp ci-preflight`, redirecting to
  `pr_wait`, `run_wait`, or `review_gate_wait` while preserving pure local
  process wait loops (such as `while pgrep -f ...; do sleep 1; done`) and
  non-polling one-shot commands. `stripProjectionShellSuffix` strips unquoted
  top-level shell fd/file redirections (such as `2>&1`) and pipes before
  projecting MCP arguments so shell suffixes never corrupt projected `files` or
  `packages` hints while quoted literals remain intact.
- **Repeated-denial circuit breaker and actionable taint (`CIRCUIT_BREAKER`,
  `src/hooks/pretool-guard/denial-circuit-breaker.ts`; `TAINT_DENIED`,
  `src/hooks/agent-bus-nudge.ts`):** on deny paths only (zero allow-path I/O,
  14-day prune, fail-open when `session_id` is absent or storage is unreadable),
  `recordSessionDenial` trips after 3 identical denials
  (`CIRCUIT_BREAKER_THRESHOLD = 3`) in 120 seconds
  (`CIRCUIT_BREAKER_WINDOW_MS = 120_000`) per `(sessionId, code)` and emits a
  `CIRCUIT_BREAKER` STOP directive. `TAINT_DENIED` leads with the action so
  short host budgets never truncate it: tells the tainted session to stop
  calling tools and tells the operator to send any chat reply to clear taint.
- **Ultragoal worker `wp` env pinning and fatal-guard abort
  (`resolveWorkerWpEnv`, `UG_WORKER_FATAL_GUARD_LOOP`,
  `src/ultragoal/execution/process-host-adapter.ts`):** pins `WP_FORCE_JIT_PATH`
  (and prepends `worktree/bin` to `PATH`) for source checkouts with executable
  `bin/wp` + `src/cli`, or pins resolved `WEBPRESSO_WP_BIN` otherwise — never
  both simultaneously — preventing `wp missing` and `wp build skew`.
  `RUNNER_SOURCE` incrementally scans `eventsPath` without piping child stdio
  and aborts the worker process group cleanly with `UG_WORKER_FATAL_GUARD_LOOP`
  after 5 consecutive `is_error: true` `tool_result` entries containing
  `GUARD_PRETOOL_FAILURE` or `TAINT_DENIED`, resetting the streak to 0 on any
  non-error `tool_result`.

## Read-before-close evidence invariant

`gh pr close` remains a permitted passthrough in `dev-routing.ts`, so closing
discipline is a mandatory evidence gate rather than a hook block:

- **Before running `gh pr close` (or any destructive GitHub close or delete
  action), read the PR body, diff, and open review threads first.**
- Never close a draft, research, or parked PR from its title, branch name, or
  staleness alone. Valuable drafts and research PRs (such as `#3012` and
  `#3046`) have been lost when execution-tier sessions closed them unread.
- Record the concrete reason and inspected evidence before closing; if the PR
  contains unlanded research or code that still has value, keep it open and
  escalate to the orchestrator or user.

## Execution-tier model hygiene

Empirical audits of DeepSeek and Gemini 4 Hydrogen sessions isolated four
recurring execution-tier failure modes that every agent and orchestrator must
guard against:

- **Read MCP tool schemas before calling `call_mcp_tool`.** Inspect the tool's
  schema file before the first invocation rather than guessing argument names or
  types. Never fall back to `WP_MCP_UNAVAILABLE=1` as a routine bypass when the
  `wp` MCP server is live — that escape exists solely for the narrow fallback
  shapes defined in `mcp-redirect-truthful-routing.md`.
- **Re-read the exact target line window after an edit mismatch or compaction.**
  After any `edit_file` target-not-found mismatch or context compaction, read
  the exact current lines of the file before editing again; do not retry stale
  hunks in a loop.
- **Gate UI and copy changes on local browser preview and user sign-off.** Never
  execute unscoped UI or copy rewrites. Any scoped UI, layout, or copy change
  requires a local browser preview and explicit user sign-off before merging
  (and frontend/UI work stays on the premium tier per
  `parallel-orchestration-quota.md`).
- **Keep commits, PR descriptions, and docs free of prompt leakage.** Never leak
  task-prompt framing, internal orchestration notes, or meta-commentary into
  commit messages, PR bodies, or repository documentation.

## Non-frontier delegation checklist

Before dispatching work to a non-frontier execution model, verify all four
items:

1. **Narrow, file-owned `ExecutableTaskContract`:** enumerate exact
   repo-relative `files` with `Create`, `Modify`, or `Delete` operations (or
   `controllerOnly` for read-only/orchestration tasks) so `GUARD_TASK_SCOPE` can
   enforce the boundary from turn 1.
2. **Deterministic, bounded verify gates:** pair each task with exact scoped
   verification commands (such as `wp test --files ...` and
   `wp format --check --files ...`) rather than prose-only checks.
3. **Mechanical pre- and post-execution checks:** rely on `PreToolUse`
   validators (`GUARD_TASK_SCOPE`, `dangerous-commands`, `dev-routing`,
   `CIRCUIT_BREAKER`), `ProcessHostAdapter` (`UG_WORKER_FATAL_GUARD_LOOP`), and
   post-run `validateCandidate` — never rely on prose-only walls.
4. **Fail-fast stop contract:** instruct workers to exit non-zero or report the
   blocker immediately on `GUARD_PRETOOL_FAILURE`, `TAINT_DENIED`, or
   `CIRCUIT_BREAKER` rather than retrying or probing workarounds.

## Deferred follow-up: MCP schema ergonomics

Reducing execution-tier MCP schema and invocation errors across `blueprint_save`,
`blueprint_finalize`, `review_gate` (including 3-minute timeout handoff),
`pr_upsert`, and `pr_merge` is explicitly tracked as a **deferred follow-up
blueprint for MCP schema ergonomics**, sequenced after the active `src/mcp/**`
PRs (`#5535`, `#5538`, `#5540`, `#5561`, `#5562`, `#5455`) merge.
