---
trigger: glob
globs: blueprints/**
---
# Promotion Gates rows — admissible targets and commands

The Trust Dossier's **Promotion Gates** table lists the commands that must pass
for the plan to be promoted. Two rules decide which rows are admissible. Both
are enforced at admission — before the command runs — and a refused row names
the rule it broke and the remedy that satisfies it.

- **Rule — reviewed tree.** A promotion gate must target a file the reviewed
  tree already carries: the plan is promoted before the implementation is
  committed, so a file the plan creates is not in the reviewed tree. Gate the
  existing files your change modifies, and treat the new files' suites as task
  verification and CI.
- **Rule — harness resolution.** A promotion gate's command must run in the
  promotion harness: the harness executes the row inside a materialized
  review-target that carries no build output, and it links this repository's
  workspace packages only when the dependency reconstruction succeeds, so a
  suite that imports a workspace package of this repository cannot be relied on
  to execute there. Keep such a suite as task verification and CI, and gate a
  suite that resolves.

The same two rules are stated where a row is authored — `wp blueprint
trust-dossier`, the blueprint template's `### Promotion Gates`, and the MCP
Promotion Gates command description — and every one of those texts is owned by
`src/blueprint/trust/gate-rules.ts`, so the policy, the scaffold, the template
and the validator cannot drift apart.

## Deferred rows at delivery

A row whose `Defer` cell is `pre-implementation` waits at promotion because its
target does not exist yet. The delivery gate is when it exists, so the delivery
verifier honours the declaration only while some other row executes: when the
gate would otherwise execute nothing, the declared rows execute under the same
command allowlist and sandbox runner as every other row. A row that then fails
fails the gate, named. A row whose targets are absent is skipped, and a
shape-deferred command (for example `wp audit blueprint-lifecycle`) stays
deferred, so a run that still executes nothing is refused with its code and the
lawful exits. A completed or archived blueprint cannot be edited, so give the
dossier a row that executes (no `Defer` cell) or a `### Delivery integration
checks` table at plan time.
