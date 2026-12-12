---
trigger: glob
globs: '**/*.{test,spec}.{ts,tsx,js,jsx},src/audit/test-scan-perf.ts'
---
# Test scan performance

Unit and contract tests must not walk the whole repository with
`readdirSync` / `statSync` / `readFileSync` and paper over the cost with a
30s+ per-test timeout.

## Forbidden pattern

```ts
const repoRoot = findRepoRoot();
const walk = (dir: string) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
      continue;
    }
    const text = readFileSync(full, "utf8");
    // ...
  }
};
walk(repoRoot);

it("scan", () => {
  /* ... */
}, 30_000); // band-aid
```

## Preferred

```ts
// Tracked files only — seconds, not tens of seconds.
const stdout = execFileSync(
  "git",
  ["-C", root, "grep", "-l", "-I", "-E", "RETIRED_SPECIFIER_A|RETIRED_SPECIFIER_B"],
  { encoding: "utf8" },
);
```

Or walk a **bounded** fixture / package tree (not `findRepoRoot()` / `process.cwd()`).

## Guardrail

| Surface    | Contract                           |
| ---------- | ---------------------------------- |
| Audit      | `wp audit test-scan-perf`          |
| Guardrails | included in `wp audit guardrails`  |
| Scope      | affected-safe (changed test files) |

### Opt-out

```ts
// test-scan-perf-allow — one-off inventory with justification
walk(repoRoot);

// or once per file:
// test-scan-perf-allow-file — full inventory intentionally walks the tree
```

## Related

- Implementation: `src/audit/test-scan-perf.ts`
- CI workers/cache: `ci-test-perf` (workflow-level, separate concern)
