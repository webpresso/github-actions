---
trigger: glob
globs: pnpm-workspace.yaml,**/package.json
---
# TypeScript 7 required at consumers

The Webpresso toolchain runs on TypeScript 7.0.2. Consumer repositories must use
this exact version so their typecheck, build, and shipped declarations match the
compiler the app ships and tests against.

## What is enforced

`wp audit typescript-version` runs as part of `wp audit guardrails`. It fails
when the `typescript` compiler is anything other than exactly `7.0.2`, in
either:

- the default or named catalog pin in `pnpm-workspace.yaml`, including its
  matching resolved `pnpm-lock.yaml` catalog entry; or
- a direct `typescript` dependency or devDependency in any `package.json`.
  A `catalog:` reference is accepted only when its selected catalog resolves
  exactly to `7.0.2`; ranges, tags, and `workspace:` references are rejected.
- the retired `@typescript/typescript6` bridge in any workspace catalog or package
  dependency section.

## Temporary exception

A consumer mid-migration may add a `typescript-version-allow` comment in
`pnpm-workspace.yaml` or a manifest to suppress the exact-pin check. It never
permits the retired `@typescript/typescript6` bridge. Remove the marker once the
repository is pinned to 7.0.2.
