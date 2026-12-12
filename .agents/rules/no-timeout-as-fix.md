---
description: Raising timeouts is never the fix
trigger: model_decision
---
# Raising timeouts is never the fix

When bounded work times out, **the timeout is the alarm, not the
bug**. A raised bound delays the next failure and silences the diagnostic.
Investigate why; no policy promises no timeouts under unbounded load or kernel
stalls.

## Design the work before dispatch

- **Quantify input.** Bound bytes, item counts, work units and worst-case
  complexity; arbitrary input is not constant-time.
- **Reuse before bespoke.** Prefer credible maintained native/repo components
  (`wp` > `vp` facade) over a new framework; name gaps.
- **Do only required work.** Recompute changed units; batch and dedupe
  identical in-flight keys where the key covers content, config, tool,
  dependency and auth scope, coverage/security intact.
- **Bound resources.** Bound each unit's work, memory, concurrency and queue;
  crossing one is a typed outcome, never an OOM or a hang.
- **Admit on one absolute end-to-end deadline** against a conservative
  cost estimate plus margin — a heuristic, not a guarantee.
  Inside the parent, cover queue, startup, service, serialization and cleanup
  reserve; children take `min(parent remaining, child cap)`, never a fresh
  budget. Preserve expiry/cancel causes; reject capacity before allocation.
  Map to existing typed outcomes, never a new enum.
- Deadlines are the last guard, not load control; the blueprint owns SLO,
  capacity and shed rate, never universal numbers.

## When you see a timeout failure, do this instead

1. **Reproduce deterministically.** Cold, isolated fixture (no warm state);
   never delete another owner's or shared cache. Capture the slow case.
2. **Profile the actual cost.** Per-hook duration, transform/import/setup,
   DNS/TLS/TTFB, serialization and hashing.
3. **Fix at the source.** Pre-bundle, split modules, cut import paths, share
   fixtures, lazy-load, cache, batch, or move work off the hot path.
4. **Document the root cause.** Name the measured cause; "bumped to 30s because
   flaky" is not durable.

## Acceptable cases for raising a bound (rare)

- The bound measured the wrong workload (e.g. 5s unit default on an integration
  test needing 30s of DB setup); document it.
- Upstream defaults do not match this codebase (e.g. a shared
  `hookTimeout: 120000` for measured WASM init). Mirror precedent, not invented
  numbers.

Otherwise you silence a diagnostic.

## Current repo-specific applications

- **Blueprint MCP discovery:** bound roots/git/recursive discovery and degrade
  to partial results + warnings (`roots_fetch_timeout`/`project_discovery_timeout`);
  never raise the MCP/tool timeout.
- **Hook runtime:** a Codex hook failing under a sanitized env needs
  path-stable binaries, not retries or larger timeouts.
- **MCP tests:** an omitted `test.timeoutMs` uses the 285-second command budget;
  it never raises Vitest's per-test deadline or the 30-second Promotion Gate
  cap. Fix the test's cost.
- **Review gate:** `REVIEW_GATE_BLOCKING_WINDOW_MS` 240 000 ms
  (`src/review/blocking-window.ts`), justified by a measured 85 s median; the
  provider idle bound is unchanged.
- **MCP request bounds:** one canonical contract —
  `MCP_TOOL_CALL_CEILING_MS` 300 000, `MCP_TEST_COMPLETION_RESERVE_MS` 15 000,
  `MCP_SAFE_TEST_BUDGET_MS` 285 000
  (`src/mcp/tools/_shared/test-budget-contract.ts`). A bound BELOW it is a
  request defect, not a slow server. Observe a running gate with ONE
  bounded `review_gate_wait` using the returned cursor/`pollAfterMs`; never
  re-invoke `review_gate`, sleep/poll, or detach it.

> **Latency-sensitive assertion paths:** never depend on wall-clock time under
> contention; drive deadline paths through an INJECTED budget or FAKE clock
> (`agent-guide.md` § Deterministic External Boundaries) and assert a TYPED
> outcome, never elapsed time. Module-constant deadlines are injectable,
> defaulting to the constant. A raised per-test bound (`}, 60_000);`) is the
> anti-pattern; fix the COST. A timeout-shaped failure RECORDS CPU-pressure; it
> never adds tolerance.
>
> Injected clock/work/byte counters plus failure controls prove the POLICY, not
> runtime. Real cancellation, settlement and quiescence need separate
> controlled runtime tests; a REAL subprocess kill keeps real timers but still
> asserts a TYPED outcome. Cold/warm and load-admission gates reuse the same
> input and reference capacity; less counted work is not a speedup.

## Cancellation, overload and hard stops

Return an explicit typed outcome, `unknown` only for genuine uncertainty; never
hide work in detached async, unbounded retry, or a raised bound. Cooperative
cancel is not preemption. Claim a runtime hard stop ONLY with real proof that
an exclusively owned worker terminated/reaped and capacity safely reused;
until quiescent, keep resources occupied and admission accounted. Late cleanup
is a missed deadline, not green. Sources:
[full report](../../../docs/research/2026-11-11-timeout-resistant-work-under-load.md),
read on demand; this rule routes.
