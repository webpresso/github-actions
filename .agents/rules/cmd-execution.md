---
trigger: always_on
---
# Command Execution Rules

## Local resource budget

Use the narrowest local command that proves the change. Use native `wp_*`
routes or the wrapped `wp` command for agent operations; use `vp` only when
`wp` has no equivalent, and `pnpm` only as a last resort. In the app
source repository, required CI on `cluster-10409` owns full source typecheck,
test typecheck, and test runs. Locally run `--affected --branch` or a manually
selected file set smaller than the affected set; do not run a full typecheck or
test sweep on this agent machine. If affected selection cannot stay bounded,
the repository policy fails closed and required CI performs the full check.
Consumer repositories retain their
declared local preflight checks unless they have their own validated
delegation policy. Never bypass configured hooks or gates.
Run `wp ci-preflight` after the final commit and before push when the repository's
pre-push hook requires its exact-state receipt.

## Scoped checks

Use scoped forms during iteration:

| Concern   | Scoped form                                                            |
| --------- | ---------------------------------------------------------------------- |
| Lint      | `wp lint --files <paths...>` / `wp lint --affected --branch`           |
| Tests     | `wp test --files <paths...>` / `wp test --affected --branch`           |
| Format    | `wp format --files <paths...>` / `wp format --affected --branch`       |
| Typecheck | `wp typecheck --affected --branch` / `wp typecheck --files <paths...>` |

For multiple file targets, write `--files` once followed by all paths, for
example `wp test --files src/a.test.ts src/b.test.ts`. Use the same form for
`wp lint`, `wp format`, and file-scoped `wp typecheck`. Quote each path containing
spaces. Repeating `--files` is accepted by the CLI but is unnecessary; prefer
the single-flag form in agent commands and documentation. Keep the initial
`--files`: bare positional paths are not accepted as file targets.

Read the command log after completion. Do not rerun a quality command just to
inspect output, and never pipe quality commands.

## Agent-facing commands

- Use MCP when an exact native route exists; otherwise use `wp ...`.
- Use `wp run ...` for repository recipes and `wp audit <kind>` for audits.
- Do not present raw TypeScript, Bun, package-manager, or tool binaries as
  agent-facing setup or quality instructions.
- Use `wp format` rather than invoking a formatter binary directly.
- Route secret-touching work through `wp secrets run`; do not ask agents to
  invoke a secret provider directly.

## Removal discipline

Legacy-removal work deletes obsolete implementation, prose, fixtures, and
assertions. Update positive authority and expected-output contracts; do not
add negative tests or permanent audits for newly added behavior or retired
tokens. Prefer net deletion across affected implementation, test, and
instruction files.

Bound hot paths and return partial results with warnings where a bounded
operation cannot finish. Do not raise timeouts, add retry loops, or hide work
asynchronously to make a slow command appear successful.
