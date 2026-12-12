---
trigger: glob
globs: .changeset/**,.github/workflows/*.yml,package.json,CHANGELOG.md,src/**
---
# Changesets Release Workflow

Release-visible package changes use Changesets. A changeset records the
published package, the version bump, and the user-facing summary for the
automated release workflow.

## Merge gate

- Use a changeset for a release-visible package, deployable application, or
  published instruction surface.
- A diff that touches no versionable workspace package (the packages Changesets
  can version, plus the workspace packages they depend on) and no
  release-configuration file (`pnpm-workspace.yaml`, `.changeset/config.json`,
  `.npmrc`, root `package.json`, `pnpm-lock.yaml`, root `tsconfig*.json`,
  `patches/`, `.github/workflows/release.yml`) needs no changeset and no
  `Changeset-exempt:` trailer; the audit and PR readiness derive that from the
  diff.
- `Changeset-exempt: <reason>` remains for a package diff with a documented
  reason not to release, such as test-only or non-shipped maintenance inside a
  versionable package.
- Default agent-authored changesets to `patch`. Ask before selecting `minor` or
  `major`.
- Keep the changeset with the implementation commit; do not cite an
  uncommitted changeset as verification evidence.

## Release workflow

1. Add the changeset and commit it with the implementation.
2. Merge the change so CI can create or update the Version Packages PR.
3. Merge the Version Packages PR; the committed release workflow versions and
   publishes through its configured trusted-publisher or equivalent CI path.

Do not run versioning or publishing commands locally for an established
release. Never bump `package.json#version` by hand, create release tags by
hand, publish from a dirty worktree, or use a local publish as a fallback for
a failed CI release.

```bash
wp run changeset:status
```

Follow the repository's committed Changesets configuration and workflow for
package names, public access, trusted publishing, and release verification.
