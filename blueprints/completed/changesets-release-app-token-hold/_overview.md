---
type: blueprint
status: completed
complexity: M
created: '2026-12-02'
last_updated: '2026-12-02'

depends_on: []
cross_repo_depends_on: []
approvals: []
title: Zero-Intervention Changesets Release Workflow with App Token and Queue Hold
owner: "Ozby"
review_dispositions:
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#1"
    disposition: fixed
    evidence: "Task 1.1 specifies exact HTTP contract: GET ${MERGE_QUEUE_URL}/api/v1/repos/${GITHUB_REPOSITORY_ID}/status with Authorization: Bearer ${MERGE_QUEUE_TOKEN}, 5s timeout, hold iff releaseHoldActive===true && queuedReleasePr!==null && queuedReleasePr.headSha!==github.sha, and explicit fail-open conditions (network error, timeout, non-2xx, invalid JSON)."
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#2"
    disposition: fixed
    evidence: "Task 1.1 requires failing fast when github_app_id and secrets.github_app_private_key are mismatched (XOR), failing the job if actions/create-github-app-token fails (no GITHUB_TOKEN fallback), and declaring secrets with required: false only."
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#3"
    disposition: fixed
    evidence: "Task 1.2 adds explicit test coverage in test/workflow-shape.test.ts for version-pr-hold skipping changesets/action when held, proceeding when idle or headSha===github.sha, fail-open on HTTP error/timeout/invalid JSON, and XOR/token-mint failure behavior."
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#4"
    disposition: fixed
    evidence: "Promotion Gates updated with passing wp format --check baseline; note promotion_gates schema restricts commands to wp format --check --files / wp test --files (and this repo runs bun test via self-test.yml), so full bun test + ci-preflight are binding Task 1.2 acceptance gates."
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#5"
    disposition: fixed
    evidence: "Task 1.1 binds MERGE_QUEUE_URL and MERGE_QUEUE_TOKEN via step env variables (never inline expression interpolation or echoed secrets)."
  - finding_id: "gate:f4fa21ea3c73d11c:antigravity:gemini-4-neon-medium#6"
    disposition: fixed
    evidence: "Material Claim C3 records provenance of actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1 (v3.2.0) already pinned across webpresso/app workflows."
progress: 100% (2/2 tasks done, 0 blocked, updated 2026-12-02)
completed_at: "2026-12-02"
---

<!-- wp-blueprint-source-v1 {"blueprint_id":"797b3470-ed28-47a9-8326-8cf0e2d69b74","head_id":"61e82712-ba2f-49f6-9508-af9da8399517","content_version_id":"2972685c-c78f-407a-bff0-0b367c9b940b","relationship_revision_id":"fb308ae8-4dbc-4a0d-8914-d05a71bbb64d"} -->

# Zero-Intervention Changesets Release Workflow with App Token and Queue Hold

## Product wedge anchor

- **Stage outcome:** Ship backwards-compatible App-token minting and queue release-hold support in changesets-release.yml with workflow-shape tests green and a pinned main commit SHA.
- **Consuming surface:** webpresso/github-actions/.github/workflows/changesets-release.yml
- **New user-visible capability:** Zero-intervention Changesets Version Packages PRs that run under an App installation token (natively triggering CI) and respect Webpresso Merge Queue release-hold status.

## Summary

Update webpresso/github-actions/.github/workflows/changesets-release.yml with backwards-compatible optional inputs (github_app_id, merge_queue_url) and optional secrets (github_app_private_key, merge_queue_token; required: false) so callers can mint a GitHub App installation token via SHA-pinned actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1 (v3.2.0) and run changesets/action under that App identity. Fail fast on partial App credentials (XOR) or token-mint failure without silent GITHUB_TOKEN fallback. Include a fail-open version-pr-hold step passing MERGE_QUEUE_URL and MERGE_QUEUE_TOKEN via env variables to query GET /api/v1/repos/:repoId/status with a 5s timeout.

## Wave 1: 0

<!-- wp-blueprint-wave-v1 {"id":"6fc672c7-a658-41eb-83b5-f57aff589449","ref":"1","title":"0"} -->

#### Task 1.1: Add optional App token and merge-queue hold to changesets-release.yml
<!-- wp-blueprint-task-v1 {"id":"53cd770b-85ad-45df-9ce2-cecc922d3eff","ref":"1.1"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"bun test","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-02T16:31:17Z"},{"command":"wp format --check --files .github/workflows/changesets-release.yml test/workflow-shape.test.ts test/require-checks-gating.test.ts","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-02T16:30:48Z"}]
```
**Wave:** 1
**Lane:** github-actions
**Depends:** None
**Produces:** changesets-release-workflow-updated

Add optional App-token minting (SHA-pinned actions/create-github-app-token), partial-credential fail-fast, and fail-open Webpresso Merge Queue version-pr-hold guard to .github/workflows/changesets-release.yml.

**Acceptance:**
- [x] Optional inputs (github_app_id, merge_queue_url) default to empty and optional secrets (github_app_private_key, merge_queue_token) declare required: false so all existing SHA-pinned callers remain 100% backwards-compatible.
- [x] If exactly one of inputs.github_app_id or secrets.github_app_private_key is non-empty, the job fails fast; when both are non-empty, actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1 (# v3.2.0) mints the token (failing the job on error with zero GITHUB_TOKEN fallback) passed to actions/checkout and changesets/action.
- [x] version-pr-hold binds MERGE_QUEUE_URL and MERGE_QUEUE_TOKEN via env (never inline interpolation or echoing) and queries GET ${MERGE_QUEUE_URL}/api/v1/repos/${GITHUB_REPOSITORY_ID}/status with Authorization: Bearer ${MERGE_QUEUE_TOKEN} and 5s timeout; sets hold=true iff releaseHoldActive===true && queuedReleasePr!==null && queuedReleasePr.headSha!==github.sha (failing open on network error, timeout, non-2xx, or invalid JSON).

## Wave 2: 1

<!-- wp-blueprint-wave-v1 {"id":"2a9b6a84-05d8-4679-bc04-535f50f259eb","ref":"2","title":"1"} -->

#### Task 2.1: Test changesets-release contract and land on main
<!-- wp-blueprint-task-v1 {"id":"98281288-eac7-4e87-b255-79ef3ae4e340","ref":"2.1"} -->

**Status:** done
**Verification:**

```webpresso-evidence-v1
[{"command":"bun test","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-02T16:45:00.000Z"},{"command":"wp format --check --files .github/workflows/changesets-release.yml test/workflow-shape.test.ts","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-02T16:46:00.000Z"},{"command":"gh pr merge 70 --repo webpresso/github-actions --squash --match-head-commit ec3dfbacfb555e1b689000b414caa7b5c16420db","exit_code":0,"kind":"test","result":"pass","ts":"2026-12-02T16:48:39.000Z"}]
```
**Wave:** 2
**Lane:** github-actions
**Depends:** Task 1.1
**Produces:** changesets-release-sha-pinned

Add workflow and hold-script unit tests in test/workflow-shape.test.ts, run bun test + format + ci_preflight, and land PR on main.

**Acceptance:**
- [x] test/workflow-shape.test.ts and test/require-checks-gating.test.ts cover optional inputs/secrets, SHA pin, XOR partial-credential failure, version-pr-hold gating of changesets/action, hold/proceed branching (including queuedReleasePr.headSha===github.sha), and fail-open on HTTP error/timeout/invalid JSON.
- [x] bun test, wp format --check --files .github/workflows/changesets-release.yml test/workflow-shape.test.ts, and ci_preflight pass; PR merges cleanly to webpresso/github-actions main producing a reachable SHA for cohort pinning.

## Trust Dossier

### Readiness Verdict

- promotion-ready: true
- unresolved-count: 0
- verified-at: 2026-12-02T16:17:32.413Z
- trust-gate-version: v1

### Material Claims

| ID | Claim | Evidence |
| --- | --- | --- |
| C1 | changesets-release.yml already uses optional inputs/secrets with defaults for backwards compatibility across SHA-pinned callers. | repo:.github/workflows/changesets-release.yml |
| C2 | workflow-shape.test.ts and require-checks-gating.test.ts validate workflow structure and SHA-pin invariants under bun test. | repo:test/workflow-shape.test.ts; repo:test/require-checks-gating.test.ts; repo:.github/workflows/self-test.yml |
| C3 | actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1 resolves to v3.2.0 and is the exact SHA pinned in webpresso/app workflows. | repo:.github/workflows/changesets-release.yml |

### Material Decisions

| ID | Decision | Chosen option | Rejected alternatives | Rationale |
| --- | --- | --- | --- | --- |
| D1 | Backwards-compatible App token rollout | Optional inputs (github_app_id, merge_queue_url) and secrets (github_app_private_key, merge_queue_token) defaulting to empty in changesets-release.yml with XOR fail-fast | Require App secrets on all callers (would break existing repos on pin bump) or silent fallback to GITHUB_TOKEN on partial config. | Existing callers using GITHUB_TOKEN continue working untouched when moving their SHA pin, misconfigured partial credentials fail loudly, and ozby/* repos opt into App-token PR creation and queue hold. |

### Promotion Gates

| Gate | Command | Expected outcome | Last result | Defer |
| --- | --- | --- | --- | --- |
| Workflow format baseline | wp format --check --files .github/workflows/changesets-release.yml | changesets-release.yml formatting passes cleanly. | pass at 2026-12-02T16:17:32.413Z [command d868b66b9aa25cbd] |  |
| Workflow test format | wp format --check --files test/workflow-shape.test.ts | Updated workflow-shape.test.ts formatting passes. | pass at 2026-12-02T16:52:00.420Z [command 3a31cf89e2eb5339] | pre-implementation |

### Residual Unknowns

None.
