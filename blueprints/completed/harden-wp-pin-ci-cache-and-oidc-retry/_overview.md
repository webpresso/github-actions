---
type: blueprint
title: "Harden wp version defaults, CI cache fallback, and OIDC release-session retries"
status: completed
completed_at: '2026-12-05'
complexity: M
owner: "Antigravity"
created: "2026-12-05"
last_updated: "2026-12-05"
tags:
  - "ci"
  - "github-actions"
  - "wp-pin"
  - "oidc"
  - "durability"
review_dispositions:
  - finding_id: "gate:383ed6b8718131e8:antigravity:claude-sonnet-5-5-medium#1"
    disposition: fixed
    evidence: "Task 1.3 and Task 2.1 specify single-retry fallback to registry.npmjs.org (WP_CI_CACHE_ACTIVE unset, verify_store_integrity=true, terminal on second failure) plus Self-test simulation via stub registry failing post-probe."
  - finding_id: "gate:383ed6b8718131e8:antigravity:claude-sonnet-5-5-medium#2"
    disposition: fixed
    evidence: "Task 1.3 specifies pre-restore/pre-install emptiness check exporting store_started_empty=true|false and Task 2.1 adds Self-test coverage for both empty and non-empty stores."
  - finding_id: "gate:383ed6b8718131e8:antigravity:claude-sonnet-5-5-medium#3"
    disposition: fixed
    evidence: "Task 1.2 extracts OIDC retry helper with mocked-fetch + fake-timer unit tests (500/502/503/504, timeout, 4xx, exhaustion) and Task 2.1 adds zizmor, version-sync check, and Self-test harness."
  - finding_id: "gate:383ed6b8718131e8:antigravity:claude-sonnet-5-5-medium#4"
    disposition: fixed
    evidence: "Task 1.2 and md-oidc-retry unify one retry predicate (500/502/503/504, fetch TypeError, TimeoutError; 3 attempts; 10s per-attempt AbortSignal timeout) across mintOidcJwt and idempotent callReleaseSession."
  - finding_id: "gate:a73c5158fe06fff1:antigravity:approval-retry:2:claude-sonnet-5-5-medium#1"
    disposition: fixed
    evidence: "Task 1.2 description, acceptance 1, and md-oidc-retry now state the explicit 10s per-attempt AbortSignal.timeout(10000) and derive total max wait = 3 * 10s + 1s + 2s + <=500ms jitter = 33.5s, asserted with fake timers in the unit test."
progress: 100% (4/4 tasks done, 0 blocked, updated 2026-12-05)
---

<!-- wp-blueprint-source-v1 {"blueprint_id":"cfb25fa9-b123-4f2f-b476-ff21a82dcd18","head_id":"197f3c40-9d19-458d-97ac-3cb9e402cf8d","content_version_id":"9a628245-1ad5-49c2-acde-0a87678ab302","relationship_revision_id":"c31bb1d8-7daa-4f9f-b6f7-243ac1564a5b"} -->

# Harden wp version defaults, CI cache fallback, and OIDC release-session retries

## Product wedge anchor

- **Stage outcome:** Reusable workflows install a published wp release by default, survive mid-install ci-cache restarts, and retry transient OIDC transport failures.
- **Consuming surface:** .github/workflows/cloudflare-production.yml, .github/workflows/cloudflare-preview.yml, .github/workflows/changesets-release.yml, .github/workflows/webpresso-security.yml, .github/actions/setup-wp/action.yml, .github/actions/setup-webpresso-toolchain/action.yml, .github/workflows/self-test.yml
- **New user-visible capability:** All callers of shared Cloudflare, release, and security workflows resolve wp v0.0.27 without 404s and recover cleanly from transient OIDC/cache faults.

## Summary

## Problem & Evidence

`webpresso/app-releases` currently publishes only `v0.0.26` and `v0.0.27`, yet all four reusable workflows (`.github/workflows/cloudflare-production.yml:96`, `cloudflare-preview.yml:90`, `changesets-release.yml:56`, `webpresso-security.yml:27`) and `.github/workflows/self-test.yml:506` still default to `wp_version: "0.0.21"`. As observed in `monorepo` runs `47553850321` (`Live Smoke`) and `47554408991` (`Apex Drift Auto-Heal`), `setup-wp` fails with `curl: (22) 404` on `v0.0.21/wp-linux-x64.tar.gz`. Additionally, `.github/actions/setup-wp/action.yml:525` enforces `login_floor="0.0.24"` with `auth: auto`, `.github/actions/setup-webpresso-toolchain/action.yml:32-75` disables the GHA pnpm cache when `WP_CI_CACHE` passes its initial ready probe without an install-time fallback and sets `pnpm_config_verify_store_integrity=false` regardless of whether the store started empty, and `.github/workflows/changesets-release.yml:257-298` only retries HTTP 502-504 once in `callReleaseSession` without retrying fetch/timeout throws or `mintOidcJwt()` 5xx errors.

## Lane Alignment

- `webpresso/github-actions` has 0 open PRs on 2026-12-05; clear field.

## Decision Summary

- **Principles:** Fail closed on integrity/auth, retry only classified transient faults with bounded backoff, single-source default `wp_version`, zero unpinned action refs.
- **Drivers:** Restore failing `monorepo` CI/deploy workflows immediately, survive mid-install `ci-cache` drops, harden OIDC release reliability.
- **Options & Rejections:**
  - *Option A (Chosen):* Bump reusable defaults to `"0.0.27"`, keep `login_floor="0.0.24"` unchanged while updating docs/notes to reflect `0.0.27`, extract the OIDC retry helper so it is unit-tested against mocked `fetch` and fake timers, check store emptiness before restore/install, and provide an explicit fallback install wrapper/contract when `WP_CI_CACHE_ACTIVE=true`.
  - *Option B (Rejected):* Re-upload deleted `v0.0.21` release artifacts — perpetuates legacy CLI lacking `wp auth ci`.

## Artifact Proof

1. `gh run list -R webpresso/github-actions --workflow "Self-test" --limit 1` green on the new commit SHA (covering OIDC retry unit/harness tests, empty vs non-empty store integrity scoping, `WP_CI_CACHE` mid-install fallback test, default-version sync check, and `zizmor`).
2. `monorepo` `Live Smoke` green after downstream pin bump (tracked in `monorepo` blueprint).

## Wave 1: 1

<!-- wp-blueprint-wave-v1 {"id":"93067036-ea4b-4451-a426-72620fa97305","ref":"1","title":"1"} -->

#### Task 1.1: Bump default wp_version to 0.0.27 across reusable workflows
<!-- wp-blueprint-task-v1 {"id":"02ba530c-44bc-4d52-b517-69cca3677609","ref":"1.1"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"bun test test/setup-wp-current-information.test.ts test/setup-wp-auth.test.ts","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-05T19:31:00Z"}]
```
**Wave:** 1
**Lane:** ci-workflows
**Depends:** None

Update default wp_version from "0.0.21" to "0.0.27" across .github/workflows/cloudflare-production.yml:96, cloudflare-preview.yml:90, changesets-release.yml:56, and webpresso-security.yml:27; keep setup-wp/action.yml:525 login_floor="0.0.24" unchanged while updating comments for 0.0.27.

**Acceptance:**
- [x] Default wp_version is "0.0.27" across cloudflare-production.yml, cloudflare-preview.yml, changesets-release.yml, and webpresso-security.yml.
- [x] setup-wp/action.yml retains login_floor="0.0.24" (unchanged value) and updates documentation/comments to note 0.0.27 compatibility.

#### Task 1.2: Extract, retry-harden, and unit-test OIDC release-session helper
<!-- wp-blueprint-task-v1 {"id":"9000811d-f19b-429f-b1e4-becbd6652ec3","ref":"1.2"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"bun test test/oidc-release-session.test.ts && bun test test/workflow-shape.test.ts -t \"changesets-release\"","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-05T19:31:15Z"}]
```
**Wave:** 1
**Lane:** release-oidc
**Depends:** None

Extract and harden the OIDC release-session helper used by .github/workflows/changesets-release.yml:257-298 with unit tests: apply a 10s per-attempt AbortSignal.timeout(10000), retry HTTP 500/502/503/504, fetch network errors, and TimeoutError up to 3 attempts with 1s + 2s + <=500ms jitter backoff (worst-case 3 * 10s + 3.5s = 33.5s) across mintOidcJwt() and idempotent callReleaseSession(), failing fast on 4xx and asserting the schedule with fake timers.

**Acceptance:**
- [x] Both mintOidcJwt() and callReleaseSession() use a 10s per-attempt AbortSignal.timeout(10000) and retry exclusively on HTTP 500/502/503/504, fetch network TypeError, and AbortSignal TimeoutError up to 3 total attempts with backoff delays of 1s after attempt 1 and 2s after attempt 2 plus 0-500ms jitter total (worst-case total elapsed time = 3 * 10s attempts + 1s + 2s + 0.5s jitter = 33.5s vs 5m job timeout), noting /api/v1/oidc/release-session is idempotent.
- [x] Non-retryable 4xx errors fail immediately without retry.
- [x] Extracted retry helper (.github/scripts/oidc-release-session.mjs or .ts + unit test) uses mocked fetch and fake timers to assert the 1s/2s+jitter backoff schedule, 10s per-attempt timeout, 500/502/503/504 recovery, timeout recovery, 4xx immediate failure, and 3-attempt exhaustion.

#### Task 1.3: Scope store integrity check pre-restore and implement ci-cache fallback
<!-- wp-blueprint-task-v1 {"id":"c7d7db03-e224-4b01-a94b-175d12c8e7d9","ref":"1.3"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"bun test test/pnpm-install-fallback.test.ts test/setup-wp-current-information.test.ts && bun test test/workflow-shape.test.ts -t \"configures self-hosted pnpm store\"","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-05T19:34:45Z"}]
```
**Wave:** 1
**Lane:** toolchain-cache
**Depends:** None

Harden .github/actions/setup-webpresso-toolchain/action.yml:32-75: check store directory emptiness before any restore/install to gate pnpm_config_verify_store_integrity=false, and add an executable fallback install action/script that retries pnpm install once against registry.npmjs.org (with verify_store_integrity=true and WP_CI_CACHE_ACTIVE unset; terminal if fallback fails) on mid-install cache failure.

**Acceptance:**
- [x] Store directory emptiness is checked in setup-webpresso-toolchain BEFORE any cache restore or install and exported as step output store_started_empty=true|false; pnpm_config_verify_store_integrity=false is exported only when store_started_empty=true.
- [x] A concrete composite action/wrapper step retries pnpm install once with pnpm_config_registry=https://registry.npmjs.org/, pnpm_config_verify_store_integrity=true, and WP_CI_CACHE_ACTIVE unset if install fails while WP_CI_CACHE_ACTIVE=true; a failed fallback fails the job terminally.

## Wave 2: 2

<!-- wp-blueprint-wave-v1 {"id":"355d6be9-ff8a-4d87-8cdb-ddde8307bc32","ref":"2","title":"2"} -->

#### Task 2.1: Verify OIDC retries, fallback, store scoping, version sync, and zizmor in self-test
<!-- wp-blueprint-task-v1 {"id":"10d1deee-b024-42e6-9736-63548b32b6ba","ref":"2.1"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"wp format --check && wp lint --files .github/scripts/oidc-release-session.mjs test/oidc-release-session.test.ts test/pnpm-install-fallback.test.ts && bun test","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-05T19:44:35Z"}]
```
**Wave:** 2
**Lane:** verification
**Depends:** Task 1.1, Task 1.2, Task 1.3

Update .github/workflows/self-test.yml (including line 506 wp pin) to test the OIDC retry helper, empty vs non-empty store integrity scoping, mid-install WP_CI_CACHE fallback simulation (stub registry failing after probe), default wp_version consistency across all workflows, and zizmor; publish the new commit SHA.

**Acceptance:**
- [x] self-test.yml pins wp_version "0.0.27", runs the OIDC retry unit tests, verifies empty vs non-empty pnpm store integrity scoping, uses a stub registry that passes the ready probe and fails on install to assert fallback to registry.npmjs.org succeeds, verifies all workflow wp_version defaults match 0.0.27, and passes zizmor.
- [x] Self-test passes on PR and main; new commit SHA is recorded for downstream monorepo/app/framework pins.

## Trust Dossier

### Readiness Verdict

- promotion-ready: true
- unresolved-count: 0
- verified-at: 2026-12-05T19:20:09.248Z
- trust-gate-version: 1

### Material Claims

| ID | Claim | Evidence |
| --- | --- | --- |
| mc-1 | cloudflare-production.yml:96 defaults wp_version to 0.0.21 | repo:.github/workflows/cloudflare-production.yml |
| mc-2 | cloudflare-preview.yml:90 defaults wp_version to 0.0.21 | repo:.github/workflows/cloudflare-preview.yml |
| mc-3 | changesets-release.yml:56 defaults wp_version to 0.0.21 and retries only HTTP 502-504 once in callReleaseSession | repo:.github/workflows/changesets-release.yml |
| mc-4 | webpresso-security.yml:27 defaults wp_version to 0.0.21 | repo:.github/workflows/webpresso-security.yml |
| mc-5 | setup-wp/action.yml:525 sets login_floor="0.0.24" with auth: auto | repo:.github/actions/setup-wp/action.yml |

### Material Decisions

| ID | Decision | Chosen option | Rejected alternatives | Rationale |
| --- | --- | --- | --- | --- |
| md-wp-pin | Target wp release and login_floor policy for reusable workflows | Update reusable defaults to published 0.0.27 while keeping login_floor="0.0.24" unchanged | Re-uploading deleted v0.0.21 release tarballs or raising login_floor to 0.0.27 | v0.0.27 is live on webpresso/app-releases with wp auth ci; keeping login_floor="0.0.24" avoids breaking legacy callers pinned below 0.0.27. |
| md-oidc-retry | OIDC release-session retry scope and bounds | 3 attempts with 10s per-attempt AbortSignal.timeout(10000) and 1s/2s + <=500ms jitter backoff (33.5s max wait) on HTTP 500/502/503/504, fetch TypeError, and TimeoutError across mintOidcJwt and idempotent callReleaseSession | Unbounded retries, un-timed fetches, or inconsistent retry predicates between mintOidcJwt and callReleaseSession | Unified retry predicate with explicit 10s per-attempt cap keeps total worst-case elapsed time (3*10s + 3.5s = 33.5s) well within the 5m job timeout while failing fast on 4xx. |

### Promotion Gates

| Gate | Command | Expected outcome | Last result |
| --- | --- | --- | --- |
| format-cloudflare-production | wp format --check --files .github/workflows/cloudflare-production.yml | Formatting check passes on cloudflare-production.yml | pass at 2026-12-05T19:20:09.248Z [command 179144820fa41505] |
| format-changesets-release | wp format --check --files .github/workflows/changesets-release.yml | Formatting check passes on changesets-release.yml | pass at 2026-12-05T19:20:09.248Z [command d868b66b9aa25cbd] |
| format-self-test | wp format --check --files .github/workflows/self-test.yml | Formatting check passes on self-test.yml | pass at 2026-12-05T19:20:09.248Z [command d065b033b2302993] |

### Residual Unknowns

None.
