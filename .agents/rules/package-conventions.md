---
trigger: glob
globs: '**/*.ts,package.json,.npmrc'
---
# Package Conventions

## Imports and modules

- Do not use `../` parent-relative imports across package boundaries. Depend on
  the owning package and use its exported subpath.
- Consumer repositories keep `@webpresso/app-config` as their only local
  Webpresso config package. Import its documented presets and primitives; do
  <!-- docs-lint-allow-retired -->
  not add the retired `@webpresso/agent-kit`, `@webpresso/app-core`, or retired split config
  packages as project dependencies.
- Write TypeScript source as `.ts`. Use `.mjs` only when an external tool
  explicitly requires that config format.
- Treat `package.json#exports` as the public import contract. Do not rely on
  unexported deep paths.
- Public packages use ESM and declare `"type": "module"`.

## Commands and dependencies

- Use `wp` for repository commands, then `vp` only when `wp` has no equivalent,
  and raw `pnpm` only when neither facade owns the operation.
- Dependency installation is `vp install`; `wp install` installs agent tools.
- Do not document `npm install`, `npx`, local `file:` pins, or workspace pins as
  the consumer setup path.
- Add dependencies to the package that imports them. Do not rely on hoisting or
  undeclared workspace availability.

## Releases

- Release-visible package changes use Changesets. Follow
  `changeset-release.md`; do not bump versions or publish locally.
- Public package manifests declare public npm visibility through
  `publishConfig` and build their declared output before release.
- Keep credentials out of files and commands. Publishing belongs to the
  repository's trusted release workflow.
