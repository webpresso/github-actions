---
description: TypeScript coding conventions
trigger: model_decision
---
# TypeScript coding conventions

Principal-level non-negotiables. Most are enforced via oxlint; the rest are
enforced by review and the repo's quality gates.

## Type safety

- **Zero `any`** — not in source, not in tests, not in `// @ts-ignore` comments. Use `unknown` + a narrowing step, or a real type.
- **No non-null assertions (`!`)** unless paired with a comment that explains the invariant. Prefer a runtime check.
- **No TypeScript `enum`** — use `as const` objects + union literals. Enums produce runtime code and defeat tree shaking.
- **No stringly-typed state machines** — finite wire states, lifecycle values,
  verdicts, tool status strings, and error codes need named `as const` maps or
  tuples plus exported union types (`FOO_STATUS`, `FOO_STATUSES`,
  `FooStatus`). Tests should import those constants instead of restating the
  strings.
- **No `namespace`** — ES modules only.
- **Prefer `type` over `interface`** for non-extended shapes; use `interface` only when declaration merging is genuinely needed.
- **Readonly by default** — `readonly T[]` for array params that aren't mutated; `Readonly<T>` for object params; `as const` for literal maps.

## Control flow and complexity

- **Max cognitive complexity 8** (oxlint). Break out early returns; extract helpers.
- **No `var`**. `const` everywhere; `let` only when reassigned.
- **No `alert` / `confirm` / `prompt`** in app/worker code.
- **No default exports** in new code. Named exports improve refactors, renames, and auto-imports.
- **No `any`-typed catch bindings** — `catch (error: unknown)` then narrow.

## Imports and module boundaries

- **No `../../../..` relative ladders**. Use the nearest workspace alias (e.g. `@scope/<package>/<surface>` — pnpm workspaces with TS path aliases).
- **No cross-package deep imports** — import only from a package's public entry points. If you need something internal, export it or add it to the public surface deliberately.
- **No import cycles**. Oxlint flags them.
- **One-line imports only** for `type` — `import type { Foo } from "…"` — not `import { type Foo } from "…"` unless other non-type names are already there.
- **No side-effect imports** outside a small allowlist (polyfills, CSS). Tree-shaking breaks otherwise.

## Async and errors

- **No `async` without `await`**.
- **Every Promise resolves or is explicitly `void`ed** — unhandled-promise lint is on.
- **Never `throw` a non-Error** — throw `new Error(...)` or a domain error class.
- **Don't swallow errors** to satisfy a handler contract. Log with context, re-throw, or convert to a typed `Result`.
- **No bare `setTimeout`/`setInterval`** without a cleanup path (abort, clearTimeout in finally, structured concurrency).

## Logging

- Structured logs only via the repo's shared logger. No `console.log` in app code.
- Log `level`, `msg`, and a structured context object — never string-concatenate.
- Redact secrets at the logger boundary.

## Tests

- **Every test file sits next to its subject** (`foo.ts` → `foo.test.ts`); root `test/` is the exception (repo-level suites).
- **Test file names include the suite level**: `foo.test.ts`, `foo.integration.test.ts`, `foo.e2e.test.ts`.
- **Real-process boundary tests use the `*.subprocess.test.ts` suffix.** Spawn a
  real process (`git`, `bun`, `node`, `wp`) only when the process boundary is the
  subject, or for one smoke per public command; otherwise inject the port
  ([subprocess-test-admission.md](subprocess-test-admission.md)). The suffix
  routes the file to the bounded subprocess project; named offenders run
  serially. Tests that only mock child-process or adapter behavior stay in the
  unit project. This is a SUFFIX convention (not a maintained list).
- **No `.skip` / `.only`** checked in. Hook blocks these.
- **Assertions are strict**: `expect(value).toStrictEqual(...)`, not `.toMatchObject` unless intentional.
- **One behavior per test**. If you need `&& expect`, split the test.

## Files that are off-limits

See `generated-code-governance.md`. Do not edit generated code, lockfiles,
or vendored SDKs by hand.
