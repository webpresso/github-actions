---
trigger: glob
globs: tsconfig*.json,src/typecheck/planner.ts
---
# One tsconfig program per file for typecheck and type-aware lint

Type-aware `wp lint` (oxlint `typeAware` → tsgolint) types each file with the
**nearest `tsconfig.json`**, then that config's `references`. It ignores
`--tsconfig` and any other file name. A file that the nearest `tsconfig.json` neither
includes nor reaches through a reference falls into an inferred program
without your `types`, `paths` or conditions. Node globals then read as `any`,
and rules such as `no-redundant-type-constituents` report false
`'Buffer' is an 'error' type` findings, even though `wp typecheck` passes.

## Pick one layout

**Single program (scaffold default):** the root `tsconfig.json` includes
source _and_ tests. Nothing else to do.

**Split source/test lanes:** use a solution-style root:

| File                  | Holds                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `tsconfig.json`       | shared `compilerOptions`, `"files": []`, `"references"` to the two below. Keep `compilerOptions` here: bun, vite and tshy read them. |
| `tsconfig.build.json` | `extends: ./tsconfig.json`, source `include`, `exclude` of tests. `wp typecheck` default lane.                                       |
| `tsconfig.test.json`  | `extends: ./tsconfig.json`, `noEmit`, includes tests. `wp typecheck --tests` lane.                                                   |

`wp typecheck` detects a solution-style root and runs `tsc --noEmit -p` on
its single non-test reference. It refuses a solution root with zero or several
source references rather than passing on an empty program.

## Do not

- Exclude tests from a root `tsconfig.json` that owns an `include` list. Tests
  then lint in an inferred program.
- Add `references` to a root that also has `include`. `tsc` then fails with
  TS6306/TS6310 unless every reference is `composite`, and `composite` cannot
  be combined with the `noEmit` test lane.
- Reach for oxlint `--tsconfig`. It only affects import resolution, not
  type-aware rules.
- Invoke `tsc --noEmit` on a solution-style root directly. It checks zero
  files and passes. Go through `wp typecheck`.

Pinned by `src/typecheck/tests-lane-paths.test.ts` (this repo's layout) and
`src/typecheck/planner.test.ts` (lane resolution).
