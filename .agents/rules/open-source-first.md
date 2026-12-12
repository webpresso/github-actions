---
description: Open-source-first reuse
trigger: model_decision
---
# Open-source-first reuse

Functionality/design choices — one-line, trivial, task-local included —
needs a bounded reuse evaluation; size changes depth, not whether.

1. Repo-owned primitive: cite it, API, existing review; repeat
   governance/security/licensing only for new deps/load-bearing claims.
2. Native runtime/platform facility: use it; don't add a library or hand-roll
   what it covers.
3. Official upstream library: otherwise evaluate maintained registry/source
   candidates.

Search workspace, registries, docs; date it. Per serious candidate:
pinned version/revision and source; license fit; maintenance, governance,
cadence; advisories, trust boundary, data handling, check used;
runtime/OS/arch/module/packaging fit; whole-path capability — stages covered
vs left to us (a parser tokenizes: it does not establish oversized-SQLite-cell
incremental reads/native allocation, nor stages it never owned; wrappers add
their own gap); performance: measured, not marketed, or explicitly unmeasured.
Benchmark when material (contract below).

No candidate: documented bounded search — queries, sources/dates,
results, rejections; say "no suitable candidate found within this search";
blocked research is not absence.

## Decision and record

Reuse/adopt/wrap, or bespoke only for an evidenced gap no safe, maintained,
compatible candidate meets at acceptable cost; build only that gap. Partial
library coverage never justifies rebuilding the whole pipeline. No native
duplication/dependency sprawl; apply
[engineering principles](./engineering-principles.md) to new deps. Depth scales
with scope/risk; cite a current same-stack dossier. No blanket
trivial/one-consumer/task-local exemption — reduced depth only. Record durably
before deciding: owning blueprint, ADR, or planning surface (task plan/PR
description for small changes).

## Performance contract

When material (not by size), the blueprint records budget, covered path,
representative workloads/env, cold/warm per-stage/total timings, acceptance
statistic and fail threshold, and only promised dimensions (latency, memory,
throughput, startup). Enforce repeatable controlled checks: deterministic unit
guards (injected clock, work/byte/depth counters, typed refusal, cancel/cleanup)
separate from non-flaky controlled end-to-end timing; no unit wall-clock
assertions. A miss means optimize or narrow the claim, never raise a
timeout ([no-timeout-as-fix](./no-timeout-as-fix.md)) or threshold/baseline to
turn a gate green.
