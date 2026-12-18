---
type: research
last_updated: "2026-12-18"
---

## Best-Practice Research: Referencing First-Party `webpresso/github-actions` Without SHA Churn

### Direct Recommendation

Use **immutable SemVer tags (`v1.0.0`, `v1.0.1`, ...) paired with a protected floating major tag (`@v1`)** for all first-party `webpresso/github-actions` references (`actions` and `workflow_call` reusable workflows), while keeping **strict 40-character commit SHA pinning (`hash-pin`)** for all third-party and external actions (`*`).

Never reference `@main` directly: a floating major tag (`@v1`) lets callers receive non-breaking fixes and runner optimizations automatically while allowing breaking contract changes to cut `@v2` cleanly.

To enforce this safely:

1. **Maintain `@v1` automatically after CI passes** via a post-green `update-v1-tag` job at the end of `.github/workflows/self-test.yml` (on `push` to `main` after all test jobs pass) paired with `.github/workflows/update-major-tag.yml` (`push` on `v1.*.*` tags and `workflow_dispatch`), refusing any non-fast-forward rollback (`git merge-base --is-ancestor v1 "$TARGET_SHA"`). Note: `workflow_run` was explicitly rejected because `zizmor 1.28.0` flags it as `error[dangerous-triggers]`.
2. **Protect `refs/tags/v*` with GitHub repository tag rulesets** on `webpresso/github-actions`: block update, non-fast-forward, and deletion on immutable SemVer tags (`refs/tags/v*.*.*`), and block deletion on `refs/tags/v*` (allowing `GITHUB_TOKEN` in `self-test.yml` to fast-forward `v1` without HTTP 422 from an update-blocking ruleset).
3. **Configure Zizmor (`unpinned-uses`) per repository** via `.github/zizmor.yml`:
   ```yaml
   rules:
     unpinned-uses:
       config:
         policies:
           "webpresso/github-actions/*": ref-pin
           "*": hash-pin
   ```
   (Verified empirically with `zizmor 1.28.0`: the `/*` glob is required for subpath references such as `webpresso/github-actions/.github/actions/setup-wp@v1` and `webpresso/github-actions/.github/workflows/cloudflare-production.yml@v1`.)
4. **Update first-party pin guardrails (`wp audit` and repo pin scripts)** to allow `/^v[1-9]\d*$/` exclusively for `webpresso/github-actions/*`, while continuing to reject `@main`, minor/patch tags, short SHAs, and any non-SHA third-party action reference.

---

### Evidence Used

- **Official/upstream (GitHub Docs — Release management for actions)**: <https://docs.github.com/en/actions/creating-actions/about-custom-actions> and _Using release management for actions_ — recommends publishing SemVer releases (`v1.0.0`) and maintaining a moving major tag (`v1`) so consumers automatically pick up backwards-compatible updates without editing every caller workflow. Notes that GitHub's _immutable releases_ feature forbids moving tags bound to published releases, so a floating major tag must remain a Git tag (governed by tag rulesets) rather than an immutable GitHub release tag, while patch/minor tags (`v1.0.0`) can be immutable releases.
- **Official/upstream (GitHub Docs — Governing execution & SHA pinning policy)**: <https://docs.github.com/en/actions/how-to/managing-github-actions-settings-for-a-repository> and <https://docs.github.com/en/actions/security-guides/governing-execution-of-github-actions-workflows> — confirms that GitHub's _"Require actions to be pinned to a full-length commit SHA"_ setting applies to step-level actions (and blocks even org-owned `@v1` step actions when enabled at the org or repository level), whereas reusable workflows (`jobs.<id>.uses`) still allow tags. Because `repos/webpresso/github-actions` sets `sha_pinning_required: true`, internal composite-action steps inside `webpresso/github-actions` stay pinned by 40-character commit SHA (so reusable workflows remain compatible even if a caller enables `sha_pinning_required: true`), while consumer repos (`app`, `monorepo`, `framework`, `cluster-10409`) have `sha_pinning_required: false` and can consume both reusable workflows and composite actions via `@v1`. Do **not** attach a moving `# v1` comment next to a 40-character SHA pin (use exact `# v1.0.1` instead), because Zizmor `ref-version-mismatch` checks whether the comment tag points to that exact commit SHA.
- **Official/upstream (Zizmor documentation — `unpinned-uses`)**: <https://docs.zizmor.sh/audits/#unpinned-uses> — documents `rules.unpinned-uses.config.policies` mixing `ref-pin` for trusted first-party namespaces with `"*": hash-pin` for everything else.
- **Official/upstream (`actions/runner` `ActionManager.cs` / `cluster-10409` action-archive cache)**: `ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE` indexes cached action tarballs by the **server-resolved 40-character commit SHA** (`<owner>_<repo>/<sha>.tar.gz`), not by tag name. When a consumer uses `webpresso/github-actions/.../@v1`, the runner resolves `v1` to the current commit SHA and falls back to downloading the small `webpresso/github-actions` archive on a cache miss (or hits if `actionarchive` tracks it).
- **Official/upstream (Renovate Docs — `helpers:pinGitHubActionDigests`)**: <https://docs.renovatebot.com/presets-helpers/#helperspingithubactiondigests> — documents the alternative pattern (SHA-pinning internal actions + automated Renovate PRs). Not chosen as the primary mechanism because only `cluster-10409` runs Renovate today, and SHA churn forces PRs across `app`, `monorepo`, and `framework` on every shared workflow improvement.

---

### Version / Date Context

- Researched **2026-12-06**.
- Verified against **Zizmor `1.28.0`** (local binary `--offline --persona=regular`): `"webpresso/github-actions": ref-pin` without `/*` fails to match subpath uses, whereas `"webpresso/github-actions/*": ref-pin` matches both `.github/actions/*` and `.github/workflows/*` while keeping third-party `@v7` flagged under `"*": hash-pin`.
- Verified against live GitHub org and repo state on 2026-12-06: `orgs/webpresso/actions/permissions` and consumer repos (`app`, `monorepo`, `framework`, `cluster-10409`) have `sha_pinning_required: false`, whereas `repos/webpresso/github-actions/actions/permissions` enforces `sha_pinning_required: true`. `webpresso/github-actions` is public (`isPrivate: false`) and had zero tags/rulesets prior to this rollout; annotated `v1.0.0`, `v1`, and rulesets `28882196` (`refs/tags/v*.*.*`) and `28882198` (`refs/tags/v*`) were created during rollout.

---

### Repo-Local Context

- `webpresso/app` runs `wp audit secret-provider-quarantine` and `wp audit consumer-retired-product-dependency` from source (`./bin/wp`), whereas `webpresso/monorepo` and `webpresso/framework` invoke the released `wp` CLI (`0.0.27`), which still enforces `^[0-9a-f]{40}$` on `webpresso/github-actions/*` refs.
- Local pin scripts `scripts/check-workflow-action-pins.ts` in both `monorepo` and `framework` also enforce 40-character commit SHAs on every non-`./` `uses:` target.

---

### Boundaries / Non-Goals

- Does **not** relax SHA pinning for third-party actions (`actions/*`, `oven-sh/*`, `voidzero-dev/*`, `pnpm/*`, `DopplerHQ/*`, `changesets/*`, etc.): all external dependencies remain strictly 40-character commit SHA pinned.
- Does **not** permit `@main` or arbitrary branch refs in consumers: only major version tags (`/^v[1-9]\d*$/`) are allowed for `webpresso/github-actions/*`.
- If GitHub's org-level `sha_pinning_required` setting is ever turned on in the future, step-level composite actions (`setup-wp`, `setup-webpresso-toolchain`, `wait-for-checks`) would require SHA pinning again (or Renovate automation), while reusable workflows would continue to work on `@v1`.

---

### Handoff

1. Tag `v1.0.0` + `v1` on `webpresso/github-actions`, add `.github/zizmor.yml`, the post-green `update-v1-tag` job in `self-test.yml`, `.github/workflows/update-major-tag.yml`, and GitHub `v*.*.*` / `v*` tag protection rulesets.
2. Update `webpresso/app` `wp` audit rules (`secret-provider-quarantine.ts` and `consumer-retired-product-dependency.ts`) to admit `/^v[1-9]\d*$/` for `webpresso/github-actions/*` and update `app` workflows to `@v1`.
3. Update `monorepo` and `framework` local pin scripts and `.github/zizmor.yml` to admit `@v1`, temporarily keeping the new `webpresso/github-actions` SHA `# v1` until `wp 0.0.28` (carrying the updated audit rule) is released, then switch those refs to `@v1`.
