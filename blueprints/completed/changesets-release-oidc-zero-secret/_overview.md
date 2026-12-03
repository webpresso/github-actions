---
type: blueprint
status: completed
completed_at: '2026-12-03'
complexity: S
created: '2026-12-03'
last_updated: '2026-12-03'

depends_on: []
cross_repo_depends_on: []
tags: []
approvals: []
title: "Zero-Secret OIDC Changesets Release via Webpresso Merge Queue"
owner: Claude Code
review_dispositions:
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#1"
    disposition: fixed
    evidence: "Updated Summary and Material Decisions D1 to explicitly document adding id-token: write to workflow permissions as a SHA-upgrade permissions requirement for callers declaring an explicit permissions block (legacy pinned callers stay unaffected on older SHAs)."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#2"
    disposition: fixed
    evidence: "Specified exact JSON request/response contract, User-Agent: webpresso-github-actions/1.0 header, error === 'unregistered_repository' 404 distinction vs fail-closed 401/403/429/5xx, and idempotent warning-only always() hold cleanup semantics in Summary, Task 1.1, and D2."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#3"
    disposition: fixed
    evidence: "Gated oidc_session strictly on github_app_id == '' && github_app_private_key == '' && merge_queue_token == '' so merge_queue_token-only callers still run version-pr-hold as before (Task 1.1 & D1)."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#4"
    disposition: fixed
    evidence: "Clarified C3 to cite verified /health HTTP 200 baseline and documented cross-repo deployment dependency on webpresso/monorepo#multi-tenant-zero-config-merge-queue before customer pin cutover."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#5"
    disposition: fixed
    evidence: "Updated Task 1.1, Task 2.1, and acceptance criteria to emit ::add-mask:: for OIDC JWT, returned installation token, and holdReleaseToken before writing GITHUB_OUTPUT or making HTTP calls."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#6"
    disposition: fixed
    evidence: "Added strict https:// validation, trailing-slash normalization, and dynamic audience=encodeURIComponent(new URL(normalizedUrl).origin) derivation in Summary, Task 1.1, and Task 2.1."
  - finding_id: "gate:e158d39f51b638c3:antigravity:gemini-4-neon-medium#7"
    disposition: fixed
    evidence: "Expanded Task 2.1 with explicit test cases covering default-URL 404 unregistered_repository fallback, non-404/401/403/5xx fail-closed, version-pr-hold skip vs merge_queue_token preservation, empty vs non-empty hold_release_token cleanup, ::add-mask:: checks, and URL origin audience derivation."
---

<!-- wp-blueprint-source-v1 {"blueprint_id":"4cccae7b-6e6f-42e3-9293-5b8e97a8a3da","head_id":"6e27ed21-31fe-40e2-ad8f-7dcf412d41bc","content_version_id":"b062c690-56d6-4dec-a1d4-7153a18cf5af","relationship_revision_id":"b27b3c6a-24fc-40ce-86fa-e36272194b61"} -->

# Zero-Secret OIDC Changesets Release via Webpresso Merge Queue

## Product wedge anchor

- **Stage outcome:** Customer repositories on Webpresso Merge Queue run changesets-release.yml with zero static repo secrets or variables while releasing under the Webpresso Merge Queue App identity with automatic version-PR hold coordination.
- **Consuming surface:** Caller workflows pinning webpresso/github-actions/.github/workflows/changesets-release.yml@<sha> with id-token: write permission.
- **New user-visible capability:** A caller grants permissions: { contents: write, pull-requests: write, id-token: write }, omits github_app_id/github_app_private_key/merge_queue_token, and automatically obtains a scoped installation token and hold lease via POST /api/v1/oidc/release-session.

## Summary

Eliminate static per-repository MERGE_QUEUE_ADMIN_TOKEN, MERGE_QUEUE_GH_APP_ID, and MERGE_QUEUE_GH_APP_PRIVATE_KEY secrets from customer Changesets release workflows by adding OIDC release-session acquisition to .github/workflows/changesets-release.yml. Rollout & Backwards-Compatibility Contract: existing callers pinned to older commit SHAs are unaffected; upgrading to this SHA on callers that declare an explicit permissions block requires adding id-token: write (documented as a permissions bump for OIDC callers). At runtime, when github_app_id, github_app_private_key, AND merge_queue_token are ALL empty and ACTIONS_ID_TOKEN_REQUEST_URL is present, the oidc_session step normalizes merge_queue_url (default https://merge-queue.webpresso.ai, must start with https://, trailing slashes stripped), derives OIDC audience from new URL(normalizedUrl).origin, mints the GitHub OIDC JWT, masks the OIDC JWT / app_token / holdReleaseToken with ::add-mask::, and calls POST ${normalizedUrl}/api/v1/oidc/release-session (Authorization: Bearer <oidc_jwt>, User-Agent: webpresso-github-actions/1.0, body: {}) expecting { ok: true, repoId, hold, holdReleaseToken?, token, expiresAt, appSlug, botUserId }. Default-URL HTTP 404 with error === 'unregistered_repository' falls back cleanly to GITHUB_TOKEN (if not using explicit merge_queue_url), while explicit merge_queue_url errors, non-unregistered 4xx (401/403/429), 5xx, and network errors fail closed. A companion if: always() step with hold_release_token calls POST ${normalizedUrl}/api/v1/oidc/release-session/release (Authorization: Bearer ${hold_release_token}, body: { repoId, holdReleaseToken }) idempotently treating 200/404/409 as clean and logging warnings on transient 5xx so a successful release never fails during cleanup. Server-side endpoints /api/v1/oidc/release-session and /release are delivered by sister blueprint webpresso/monorepo#multi-tenant-zero-config-merge-queue before customer pin cutover.

## Wave 1: 1

<!-- wp-blueprint-wave-v1 {"id":"d52ab18f-1271-4486-b82f-9d2976f817eb","ref":"1","title":"1"} -->

#### Task 1.1: Add Zero-Secret OIDC release-session acquisition, ::add-mask:: protection, normalized origin audience, dynamic bot identity, and idempotent hold release to changesets-release.yml
<!-- wp-blueprint-task-v1 {"id":"e7b9a5f0-7aaa-43cd-859d-fff523880b8d","ref":"1.1"} -->

**Status:** done
**Wave:** 1
**Lane:** github-actions
**Depends:** None
**Produces:** changesets-release-oidc-workflow

Modify .github/workflows/changesets-release.yml to declare id-token: write in job permissions (documented as a caller SHA-upgrade permissions requirement when callers specify explicit permissions) and add an oidc_session step gated strictly on inputs.github_app_id == '' && secrets.github_app_private_key == '' && secrets.merge_queue_token == ''. In oidc_session, if ACTIONS_ID_TOKEN_REQUEST_URL is present: validate and normalize MERGE_QUEUE_URL (default https://merge-queue.webpresso.ai, require https:// protocol, strip trailing slashes), derive OIDC audience = new URL(normalizedUrl).origin, mint the OIDC JWT and emit ::add-mask:: for it, then POST ${normalizedUrl}/api/v1/oidc/release-session with Authorization: Bearer <oidc_jwt>, Content-Type: application/json, User-Agent: webpresso-github-actions/1.0, and body '{}' (10s timeout). Parse JSON { ok: true, repoId, hold, holdReleaseToken?, token, expiresAt, appSlug, botUserId }. If merge_queue_url input was empty AND HTTP 404 returns error === 'unregistered_repository', emit ran=false and fall back cleanly to GITHUB_TOKEN; on all other 4xx (401/403/404-route/429), 5xx, invalid JSON, or network errors, fail the job loudly. Before writing GITHUB_OUTPUT, emit ::add-mask:: on token AND holdReleaseToken, export ran=true, repo_id, hold, hold_release_token, app_token, app_slug, and bot_user_id. Skip version-pr-hold when oidc_session.outputs.ran == 'true' (preserving legacy merge_queue_token callers unchanged), pass oidc_session.outputs.app_token (or legacy app_token) to actions/checkout and changesets/action, set dynamic git config user.name "${app_slug}[bot]" and user.email "${bot_user_id}+${app_slug}[bot]@users.noreply.github.com", and add an if: always() && steps.oidc_session.outputs.hold_release_token != '' post-step calling POST ${normalizedUrl}/api/v1/oidc/release-session/release with Authorization: Bearer ${hold_release_token}, User-Agent: webpresso-github-actions/1.0, body { repoId, holdReleaseToken } treating 200/404/409 as clean and logging transient 5xx/network errors as warnings so cleanup never breaks a succeeded release.

**Acceptance:**
- [x] Job permissions declare id-token: write; oidc_session runs ONLY when github_app_id, github_app_private_key, AND merge_queue_token are all empty, leaving legacy merge_queue_token and static-App callers untouched.
- [x] MERGE_QUEUE_URL is validated as https://, trailing slashes stripped, and OIDC audience derived dynamically from new URL(normalizedUrl).origin; ::add-mask:: is emitted for the OIDC JWT, returned app_token, and hold_release_token prior to writing GITHUB_OUTPUT.
- [x] Broker contract POST /api/v1/oidc/release-session and /release uses explicit User-Agent: webpresso-github-actions/1.0, distinguishes default-URL unregistered_repository 404 fallback from fail-closed 401/403/429/5xx, sets dynamic <appSlug>[bot] git identity, and always() hold cleanup is idempotent and warning-only.

## Wave 2: 2

<!-- wp-blueprint-wave-v1 {"id":"74731a3d-80eb-4038-9ff0-5f1ebced9be4","ref":"2","title":"2"} -->

#### Task 2.1: Extend test/workflow-shape.test.ts for Zero-Secret OIDC release-session contract and pass QA
<!-- wp-blueprint-task-v1 {"id":"818cbf26-6cc7-417e-9d40-1924a646dca7","ref":"2.1"} -->

**Status:** done
**Wave:** 2
**Lane:** qa
**Depends:** Task 1.1
**Produces:** changesets-release-oidc-verified
**Consumes:** changesets-release-oidc-workflow

Update test/workflow-shape.test.ts to assert id-token: write permission, oidc_session gating on github_app_id == '' && github_app_private_key == '' && merge_queue_token == '', https:// URL validation and trailing-slash stripping with origin-derived OIDC audience, ::add-mask:: emission for OIDC JWT / token / holdReleaseToken, explicit User-Agent: webpresso-github-actions/1.0, extracted-script tests covering default-URL 404 unregistered_repository fallback, default-URL 401/403/5xx/network fail-closed, explicit merge_queue_url fail-closed, version-pr-hold skip when OIDC runs vs preservation when merge_queue_token is passed, dynamic bot identity outputs, always() cleanup gating for non-empty vs empty hold_release_token plus idempotent 404/409/warning-only 5xx handling, preserved legacy XOR partial-credential checks, and accurate heredoc counts. Run bun test / pnpm test, wp format --check --files .github/workflows/changesets-release.yml test/workflow-shape.test.ts, and wp ci-preflight.

**Acceptance:**
- [x] All assertions in test/workflow-shape.test.ts and test/require-checks-gating.test.ts pass under bun test and pnpm test covering every success, fallback, fail-closed, masking, hold-skip, and cleanup path.
- [x] wp format --check and wp ci-preflight pass cleanly prior to review gate.

## Trust Dossier

### Readiness Verdict

- promotion-ready: true
- unresolved-count: 0
- verified-at: 2026-12-03T01:15:41.195Z
- trust-gate-version: v1

### Material Claims

| ID | Claim | Evidence |
| --- | --- | --- |
| C1 | .github/workflows/changesets-release.yml currently declares permissions (contents: write, pull-requests: write), optional inputs (github_app_id, merge_queue_url), and optional secrets (github_app_private_key, merge_queue_token) with version-pr-hold, app_creds, and app_token steps. | repo:.github/workflows/changesets-release.yml |
| C2 | test/workflow-shape.test.ts validates changesets-release.yml permissions, inline heredoc script behavior, and SHA-pin invariants. | repo:test/workflow-shape.test.ts |
| C3 | https://merge-queue.webpresso.ai/health is verified live (HTTP 200); the sister blueprint webpresso/monorepo#multi-tenant-zero-config-merge-queue deploys POST /api/v1/oidc/release-session and /release matching this pinned schema prior to cutover. | web:https://merge-queue.webpresso.ai/health (2026-12-03) |

### Material Decisions

| ID | Decision | Chosen option | Rejected alternatives | Rationale |
| --- | --- | --- | --- | --- |
| D1 | Activation condition &amp; permissions upgrade contract for Zero-Secret OIDC vs legacy callers | Add id-token: write to changesets-release.yml permissions (existing SHA-pinned callers stay untouched until SHA bump; upgrading callers with explicit permissions blocks must add id-token: write). Gate oidc_session on github_app_id == '' &amp;&amp; github_app_private_key == '' &amp;&amp; merge_queue_token == ''; fall back to GITHUB_TOKEN only when merge_queue_url is omitted and broker returns HTTP 404 error === 'unregistered_repository', failing closed on all other 4xx/5xx/network errors. | Silently falling back on 401/403/5xx or overriding merge_queue_token callers without checking legacy secrets. | Guarantees zero static secrets for onboarded repos, preserves merge_queue_token/static-App precedence, and prevents silent downgrade attacks. |
| D2 | Broker wire schema, origin-derived OIDC audience, masking, and idempotent always() hold release | Normalize merge_queue_url (https://, no trailing slash), request OIDC audience = new URL(normalizedUrl).origin, mask OIDC JWT + app_token + holdReleaseToken via ::add-mask::, exchange via POST /api/v1/oidc/release-session for { ok, repoId, hold, holdReleaseToken, token, expiresAt, appSlug, botUserId }, and release in if: always() via POST /api/v1/oidc/release-session/release treating 200/404/409 as clean and 5xx as warning-only. | Hardcoding production OIDC audience for custom merge_queue_url values, leaving holdReleaseToken unmasked, or failing finished releases on transient hold cleanup errors. | Prevents token leaks or cross-origin OIDC audience replay while ensuring aborted or completed releases never wedge the queue or falsely fail. |

### Promotion Gates

| Gate | Command | Expected outcome | Last result |
| --- | --- | --- | --- |
| Workflow format baseline | wp format --check --files .github/workflows/changesets-release.yml | Changesets release workflow formatting passes | pass at 2026-12-03T01:15:41.195Z [command d868b66b9aa25cbd] |
| Workflow shape test format | wp format --check --files test/workflow-shape.test.ts | Workflow shape test formatting passes | pass at 2026-12-03T01:15:41.195Z [command 3a31cf89e2eb5339] |

### Residual Unknowns

None.
