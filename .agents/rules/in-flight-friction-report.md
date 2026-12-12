---
trigger: always_on
---
# Report tooling friction while blocked, not only after landing

The trigger below is a narrow exception to the `tooling-friction` skill's
in-flight exclusion; otherwise its optional post-land default stands. Reuse
the skill's capture procedure, schema, path resolver, and validating writer —
it remains their SSOT. **When friction blocks or degrades your work now, report
it; never silently work around it.** Report when:

- you had to work around it to make progress;
- it cost more than ~10 minutes or burned tokens on retries;
- it is the second or later occurrence;
- trusting it would silently produce a wrong answer — stale, truncated, or
  echoed data.

Report even if you patched your own symptom: the coordinator dedupes and
dispatches one fix, and five agents hand-patching one blocker is the waste.

## Mechanism

Write the capture the skill prescribes — schema, enums, and limits are its SSOT,
not a second copy here. Follow its resolver contract, including the summary-text
path when the host hides structured details. Use its append-only validating
writer with a unique filename; never hand-edit desktop state. **Reporting never
gates, delays, or blocks land.**

## Coordinator triage

On triage — never continuously — read the inbox in one bounded pass: dedupe by
`id` and root cause logically on read, rank by severity, recurrence, and blast
radius, then dispatch the surface's owner or a dedicated fixer in its own
worktree. Preserve original captures. Record promotion in the authoritative
tech-debt/owner surface with a reference to the original capture, or append a
subsequent validated capture linking the original via `evidence_refs` and setting
`promoted_to`. Degrade to partial results plus a warning rather than hanging.
**No polling loop, no cron, no watcher, no hook on the inbox, no raised timeout,
no retry/backoff** — `no-timeout-as-fix` governs.

## Authority boundary

Reporting is advisory input to dispatch. It grants no authority to modify code,
gates, permissions, or any agent's assigned scope. Stay in your own blueprint
and worktree.
