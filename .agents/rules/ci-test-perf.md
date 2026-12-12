---
trigger: glob
globs: >-
  .github/workflows/**,packages/app-config/src/vitest/**,src/audit/ci-test-perf.ts,catalog/base-kit/.github/workflows/**
---
# CI test performance

Coverage stays fixed: same suites, same assertions. Speed comes from **workers**, **caching**, and **optional sharding** — never from skipping tests.

## Defaults (shipped)

| Surface                                            | Contract                                                                                                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `@webpresso/app-config` `resolveDefaultMaxWorkers` | On `CI=true`, use **all logical CPUs** (2-core runners → 2 workers). Shared workspace runners (`VP_RUN_CONCURRENCY_LIMIT`) still force 1. |
| Env override                                       | `VITEST_MAX_WORKERS` (positive int) wins over defaults.                                                                                   |
| Catalog CI template                                | `catalog/base-kit/.github/workflows/ci.yml.tmpl` keeps `setup-vp` `cache: true` and does **not** pin workers to 1.                        |
| Guardrail                                          | `wp audit ci-test-perf` (included in `wp audit guardrails`)                                                                               |

Import:

```ts
import { resolveDefaultMaxWorkers } from "@webpresso/app-config/vitest/pool-defaults";
```

## Test fixtures cache themselves — never via a hook the runner may ignore

An expensive shared fixture (a database snapshot, a built bundle, a warmed
image) must **persist its own cache from the code that builds it**. Do not make
the cache depend on a config hook a package has to remember to wire.

**Vitest specifically:** `globalSetup` declared in a _project_ config is
ignored when a root config aggregates projects by path — the layout most
monorepo CI uses. A package can therefore wire `globalSetup` correctly, pass
review, and still never build its cache. Two symptoms, both misleading:

- Nothing fails. The fixture silently takes the slow fallback path.
- It only breaks under load, as an intermittent hook timeout that passes on
  rerun — so it reads as a flaky test rather than a missing cache.

Measured instance: a PGlite golden snapshot rebuilt per test file instead of
restoring — 1.1s idle (inside any budget) but 11.1s under 3x CPU
oversubscription, tripping a 5s hook. Wiring `globalSetup` into the package
config fixed it when run through that package and changed nothing in CI.

Do instead:

- Build-and-persist inside the helper (atomic temp-file + rename), with a
  **default cache path** so a package that configures nothing still gets the
  fast path. Explicit configuration may override; it must not be required.
- Make the write **best-effort** — a cache that cannot be written degrades to a
  rebuild. Caching must never fail the tests it exists to speed up.

**And verify at the entry point CI actually invokes.** A fixture measured
through a package config proves nothing about a root-shard run. Check the side
effect (does the cache file exist afterwards?), not just pass/fail — see
`no-timeout-as-fix.md`, since the tempting fix here is a bigger `hookTimeout`.

## Forbidden in CI workflows (ordinary test jobs)

- `VITEST_MAX_WORKERS: 1` / `WP_VITEST_MAX_WORKERS: 1` (or unit override = 1)
- `vitest run --maxWorkers 1` / `--no-file-parallelism` on the default suite
- Package install + test without a dependency cache (`setup-vp` `cache: true`, or `actions/setup-node` `cache: pnpm|npm|yarn|bun`)

### Intentional serial steps

Mutation/Stryker jobs are auto-exempt when the step/job name or nearby lines mention `stryker` / `mutation`. For other serial needs:

```yaml
# ci-test-perf-allow-serial — shared mutable fixture suite
- run: vp run test -- --maxWorkers=1
```

## Scaling beyond one machine

When a single job still exceeds budget **with full coverage**:

1. Prefer **Vitest sharding** (`vitest run --shard=i/n` + blob reporter merge) over raising isolation-off globally.
2. Prefer more `VITEST_MAX_WORKERS` (or a larger reviewed ARC class) over dropping suites — only after `cluster-10409-large` is proven insufficient. Do not jump to GitHub-hosted macOS/Windows for ordinary test jobs.
3. Cache **native/build artifacts** when warm steps rebuild every PR (producer-specific).

Private non-release jobs use the reviewed `cluster-10409-*` ARC classes.
GitHub-hosted runners are reserved for Release/OIDC publish (and
release-native OS builds).
See `ci-cost-local-first.md`.

## Related

- Vitest performance: https://vitest.dev/guide/improving-performance
- Guardrail implementation: `src/audit/ci-test-perf.ts`
- Consumer scaffold workflow: `catalog/base-kit/.github/workflows/ci.yml.tmpl`
