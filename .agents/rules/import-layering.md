---
description: A ubiquitous module must not gain a static heavy-layer import by accident
trigger: model_decision
---
# Import layering for ubiquitous modules

A module the whole repository loads must not gain a STATIC value import of a
heavy layer by accident: it changes module-evaluation order for every command
that reaches it, and surfaces first on the merge queue — where test ordering
finally differs — not on the PR that introduced it. #3321 is the incident:
`format.test`, `audits.test` and `cli.test` failed together while PR-level
checks were green.

Heavy static imports are **normative**, not forbidden: hundreds of production
modules import `review/`, `mcp/`, `blueprint/trust/` and `investigation/` today,
including the highest in-degree modules. A blanket ban is refuted. The supported
shape is a **reviewed allow-set**: today's edges are allowed, and a new one is a
deliberate, reviewed decision.

## The guard

`src/test/import-layering.guard.test.ts` evaluates the WHOLE live import graph on
every run — no changed-file scoping — over three tiers:

1. **Forbidden.** `worktrees/dependencies.ts` may never statically import the
   review or MCP layers. Tier 1 ignores the allow-set.
2. **Unapproved.** A heavy edge whose importer's live production in-degree is at
   or above the threshold, and which is absent from the allow-set, fails.
3. **Stale.** An allowed edge the tree no longer carries fails until pruned.

Reach a heavy layer from a widely-loaded module through
`await import("…")` on the one code path that needs it. That is the remedy the
failure names.

## Reading imports

The extractor is `es-module-lexer` (the Vite/Rollup lexer, MIT, no deps), not a
local regex or masking pass: a hand-rolled reader missed `export { x } from "…"`,
a second statement on one line, and a `from` on a later line — live defects that
had under-counted the baseline. Comment, string and template text is never an
edge; `import type` is erased while `import { type A, b }` still evaluates; and a
source the lexer cannot read fails closed, naming the file.

## Adding an edge deliberately

```bash
wp exec bun src/test/import-layering.regenerate.ts            # then read the diff
wp format --files webpresso/ci/import-layering.allow-set.json  # the writer is plain stringify
```

The command rewrites `webpresso/ci/import-layering.allow-set.json`. Never hand-edit
that file: it is generated, and the guard asserts its shape, its non-emptiness,
and that every allowed edge still exists.

## Threshold rule

The threshold is measured, never chosen by taste: the smallest value whose live
tier-2 importer set lands between 10 and 40 modules at the baseline commit. An
empty set fails the guard rather than passing vacuously. (Baseline 2026-11-09 on
the lexer: threshold 10, tier-2 set 40, 4045 modules, 12767 edges.)

## Kill criterion

If the allow-set needs more than two legitimate additions in a quarter, the
threshold is wrong for this codebase. Retire the guard rather than tuning it.

## Test-file exclusion

Test files are parsed but excluded as importers: each is its own entry point, so
its in-degree carries no fan-out meaning, and a test edge can never reach the
threshold. Their edges are absent from the allow-set for the same reason.

## Rejected mechanisms — do not reintroduce

- **Frozen or cached per-importer degrees.** Any stored degree goes stale against
  growth merged by an EARLIER pull request, so a module that becomes ubiquitous
  between regenerations silently passes — the exact case the guard exists to
  catch. Rejected twice in review; every run computes degrees from the live
  graph, and a per-module degree index is forbidden.
- **Diff-scoped evaluation.** Scoping the check to changed files answers a
  narrower question than the one that matters; no changed-file input changes the
  verdict, and diff information may narrow the MESSAGE only.

## Placement

The guard rides `wp ci-preflight`'s structural-guards stage via
`webpresso/ci/structural-guards.json`. It must be a `pathTriggers` entry with
`runWhenDelegated: true`: under delegation only path triggers flagged that way
still execute, so a `coarseTriggers` entry — or a unit-lane-only test — is
skipped exactly when a merge-queue run needs it.

## Related

- #3447 owns the degraded affected-test refusal; #3429 runner IO-stall timeouts.
- `catalog/agent/rules/evidence-discipline.md` — derive the set, assert non-empty.
