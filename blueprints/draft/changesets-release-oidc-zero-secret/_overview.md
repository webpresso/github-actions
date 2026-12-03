---
type: blueprint
status: draft
complexity: S
created: '2026-12-03'
last_updated: '2026-12-03'

depends_on: []
cross_repo_depends_on: []
tags: []
approvals: []
title: "Zero-Secret OIDC Changesets Release via Webpresso Merge Queue"
owner: Claude Code
---

<!-- wp-blueprint-source-v1 {"blueprint_id":"4cccae7b-6e6f-42e3-9293-5b8e97a8a3da","head_id":"32de4df0-e9db-45ff-b3e9-d7290a11ac29","content_version_id":"6714b6f2-96de-4f95-bee0-526cf320d7b2","relationship_revision_id":"c2b3bc9b-ff21-4eba-b9e6-5ca2a7e5c0a2"} -->

# Zero-Secret OIDC Changesets Release via Webpresso Merge Queue

## Product wedge anchor

- **Stage outcome:** Customer repositories on Webpresso Merge Queue run changesets-release.yml with zero static repo secrets or variables while releasing under the Webpresso Merge Queue App identity with automatic version-PR hold coordination.
- **Consuming surface:** Caller workflows pinning webpresso/github-actions/.github/workflows/changesets-release.yml@<sha>.
- **New user-visible capability:** A caller declares id-token: write (omitting github_app_id, github_app_private_key, and merge_queue_token) and obtains a scoped installation token and hold lease via https://merge-queue.webpresso.ai/api/v1/oidc/release-session.

## Summary

Eliminate static per-repository MERGE_QUEUE_ADMIN_TOKEN, MERGE_QUEUE_GH_APP_ID, and MERGE_QUEUE_GH_APP_PRIVATE_KEY secrets from customer Changesets release workflows by exchanging a short-lived GitHub Actions OIDC JWT (aud=https://merge-queue.webpresso.ai) at POST /api/v1/oidc/release-session (User-Agent: webpresso-github-actions/1.0), masking the returned installation token with ::add-mask::, configuring dynamic <appSlug>[bot] git authorship, and releasing any active queue hold in an always() step using the scoped holdReleaseToken returned by the broker while preserving 100% backwards compatibility with explicit static App inputs.

## Wave 1: 1

<!-- wp-blueprint-wave-v1 {"id":"d52ab18f-1271-4486-b82f-9d2976f817eb","ref":"1","title":"1"} -->

#### Task 1.1: Add Zero-Secret OIDC release-session acquisition, token masking, dynamic bot identity, and hold release to changesets-release.yml
<!-- wp-blueprint-task-v1 {"id":"e7b9a5f0-7aaa-43cd-859d-fff523880b8d","ref":"1.1"} -->

**Status:** todo
**Wave:** 1
**Lane:** github-actions
**Depends:** None
**Produces:** changesets-release-oidc-workflow

Modify .github/workflows/changesets-release.yml to declare id-token: write in job permissions and add an oidc_session step used when static github_app_id and github_app_private_key are omitted and ACTIONS_ID_TOKEN_REQUEST_URL is available. Mint the GitHub Actions OIDC JWT for audience=https://merge-queue.webpresso.ai and POST to ${MERGE_QUEUE_URL:-https://merge-queue.webpresso.ai}/api/v1/oidc/release-session with User-Agent: webpresso-github-actions/1.0. Fail closed on explicit merge_queue_url errors or 5xx/network errors, mask the returned installation token via ::add-mask::, export hold, hold_release_token, app_token, app_slug, and bot_user_id outputs, skip redundant version-pr-hold polling when OIDC session ran, configure dynamic <app_slug>[bot] git commit identity for changesets/action, and release any active hold in an if: always() step calling POST /api/v1/oidc/release-session/release with holdReleaseToken.

**Acceptance:**
- [ ] Job permissions include id-token: write and static github_app_id / github_app_private_key / merge_queue_token callers retain full XOR fail-fast and legacy behavior.
- [ ] OIDC step binds ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN, and MERGE_QUEUE_URL via env, masks returned token via ::add-mask::, never logs tokens, and sets dynamic <appSlug>[bot] identity.
- [ ] if: always() cleanup releases the hold via /api/v1/oidc/release-session/release using holdReleaseToken when hold_release_token is non-empty.

## Wave 2: 2

<!-- wp-blueprint-wave-v1 {"id":"74731a3d-80eb-4038-9ff0-5f1ebced9be4","ref":"2","title":"2"} -->

#### Task 2.1: Extend test/workflow-shape.test.ts for Zero-Secret OIDC release-session contract and pass QA
<!-- wp-blueprint-task-v1 {"id":"818cbf26-6cc7-417e-9d40-1924a646dca7","ref":"2.1"} -->

**Status:** todo
**Wave:** 2
**Lane:** qa
**Depends:** Task 1.1
**Produces:** changesets-release-oidc-verified
**Consumes:** changesets-release-oidc-workflow

Update test/workflow-shape.test.ts to assert id-token: write permission, OIDC token exchange script invariants (audience=https://merge-queue.webpresso.ai, explicit User-Agent: webpresso-github-actions/1.0, ::add-mask:: protection, fail-closed error handling when merge_queue_url is explicit, dynamic bot identity outputs, always() holdReleaseToken cleanup), preserved legacy XOR partial-credential checks, and accurate heredoc counts. Run bun test / pnpm test, wp format --check --files .github/workflows/changesets-release.yml test/workflow-shape.test.ts, and wp ci-preflight.

**Acceptance:**
- [ ] All assertions in test/workflow-shape.test.ts and test/require-checks-gating.test.ts pass under bun test and pnpm test.
- [ ] wp format --check and wp ci-preflight pass cleanly prior to review gate.

## Trust Dossier

### Readiness Verdict

- promotion-ready: true
- unresolved-count: 0
- verified-at: 2026-12-03T01:00:00.000Z
- trust-gate-version: v1

### Material Claims

| ID | Claim | Evidence |
| --- | --- | --- |
| C1 | .github/workflows/changesets-release.yml currently supports optional inputs (github_app_id, merge_queue_url) and secrets (github_app_private_key, merge_queue_token) with version-pr-hold, app_creds, and app_token steps. | repo:.github/workflows/changesets-release.yml |
| C2 | test/workflow-shape.test.ts validates changesets-release.yml permissions, inline heredoc script behavior, and SHA-pin invariants. | repo:test/workflow-shape.test.ts |
| C3 | https://merge-queue.webpresso.ai is live (/health returns HTTP 200) and will serve /api/v1/oidc/release-session for OIDC exchange. | web:https://merge-queue.webpresso.ai/health (2026-12-03) |

### Material Decisions

| ID | Decision | Chosen option | Rejected alternatives | Rationale |
| --- | --- | --- | --- | --- |
| D1 | Activation condition for Zero-Secret OIDC vs legacy GITHUB_TOKEN fallback | When static github_app_id and github_app_private_key are empty and ACTIONS_ID_TOKEN_REQUEST_URL is present, call POST /api/v1/oidc/release-session against merge_queue_url or default https://merge-queue.webpresso.ai; fall back to GITHUB_TOKEN only if the repo returns 404 unregistered and merge_queue_url was not explicitly supplied. | Require explicit enable flags on every customer release.yml or fail legacy callers that lack id-token: write. | Customer repos get zero-config secretless releases simply by granting id-token: write while legacy callers remain unbroken. |
| D2 | Releasing temporary version hold in always() without static secrets | Broker returns an opaque single-hold holdReleaseToken used exclusively by POST /api/v1/oidc/release-session/release in an always() post-step. | Require MERGE_QUEUE_ADMIN_TOKEN in caller repos or mint a second OIDC token at job end. | Preserves zero static secrets in customer repos while preventing stuck queue holds on canceled or failed runs. |

### Promotion Gates

| Gate | Command | Expected outcome | Last result |
| --- | --- | --- | --- |
| Workflow format baseline | wp format --check --files .github/workflows/changesets-release.yml | Changesets release workflow formatting passes | pass |
| Workflow shape test format | wp format --check --files test/workflow-shape.test.ts | Workflow shape test formatting passes | pass |

### Residual Unknowns

None.
