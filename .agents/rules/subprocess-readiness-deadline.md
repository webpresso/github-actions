---
trigger: glob
globs: '**/*.subprocess.test.ts,src/audit/subprocess-readiness-deadline.ts'
---
# No hand-tuned wall-clock readiness deadlines in `*.subprocess.test.ts`

The subprocess vitest lane already bounds every `*.subprocess.test.ts` file at
`testTimeout: 30_000` (`vitest.config.ts`'s `"subprocess"` project). A
file-local poll helper that races its own `Date.now()`-derived deadline
against real subprocess or process-liveness work is a redundant SECOND bound
— and it is always the one that fires first and wrong under CI contention.
Five separate incidents trace back to exactly this shape (see
`no-timeout-as-fix.md`). Deleting the inner deadline loses no safety: the
lane's own `testTimeout` still catches a genuinely hung test.

## Forbidden pattern

```ts
async function waitUntil(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) return false; // fires first and wrong under load
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}
```

## Preferred

Prefer event-driven readiness — a stdout signal from a freshly spawned `bun`
child, with `exit`/`error`/`close` listeners also unblocking so a crashed
child fails loudly instead of hanging. Use the shared
`src/test-helpers/subprocess-readiness.ts` helper (`spawnWithReadiness`)
rather than hand-rolling this pattern inline; it is the extraction of the
proven shape originally inlined in
`src/cli/auto-update/install-lock.subprocess.test.ts` and
`src/cli/commands/review.gate-concurrency.subprocess.test.ts`, both of which
now call the shared helper.

Cleanup has the same event-ordering requirement. `child.kill()` only requests
termination; it does not prove that the child or its stdio handles have closed.
If teardown recursively deletes a fixture immediately afterward, the child can
repopulate that directory during deletion and cause intermittent `ENOTEMPTY`
failures. Use `terminateChildAndWait`, which signals a survivor and resolves on
the child's `close` event, before removing child-owned fixture files:

```ts
afterEach(async () => {
  await Promise.all(children.splice(0).map((child) => terminateChildAndWait(child)));
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
```

Do not treat `exit` as the cleanup barrier: Node only guarantees that stdio has
closed at `close`.

When the wait is inherently a cross-process poll (no OS push notification
exists — e.g. confirming an arbitrary PID has died), delete the inner
deadline and poll unconditionally, letting the lane's `testTimeout` be the
sole bound:

```ts
async function waitUntil(predicate: () => boolean): Promise<boolean> {
  while (!predicate()) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}
```

## What this rule does NOT flag

A `timeoutMs`/`deadline` value passed as a bare argument into an **imported
production API** under test — that is the deadline as the _subject under
test_ (proving a typed timeout error, or a production API's own
deadline-aware behavior), and it must keep working. Examples:
`src/review/hardened-git.subprocess.test.ts` (`ReviewGitTimeoutError` proof)
and `src/blueprint/db/paths.subprocess.test.ts` (lock-acquire deadline
option).

### Why this gap is closed as designed-impossible, not left open (D4)

This scoping decision (`subprocess-test-hardening-followups` blueprint,
decision D4) is deliberate and permanent, not a TODO. The call-site
classification evidence:

- `hardened-git.subprocess.test.ts:39/51/68/81` and
  `blueprint/db/paths.subprocess.test.ts:275/277/293/296` both pass a bare
  `timeoutMs` into a production API (`runReviewGitText`/`runReviewGitBuffer`,
  `acquireProjectionDbWriteLock`/`acquireMarkdownWriteLock`) specifically to
  prove that API's own deadline behavior — a legitimate, generous-headroom
  bound that IS the subject under test.
- `review-run.background.subprocess.test.ts:93`'s original incident shape —
  `runReviewWait({ ...input, timeoutMs: 1_000, ... })` used to bound a
  readiness wait for an unrelated background subprocess — is **syntactically
  identical** to the two legitimate call sites above:
  `await someProductionCall({ timeoutMs: N })`.
- The true discriminator is whether completion is **externally driven** (a
  process exit, a lock release — the call merely observes an OS-level event)
  or **locally bounded** by the timeout argument itself defining success.
  That is a semantic property of what the call does, not something a text
  heuristic can derive from source shape alone.
- Paired fixtures pinning both shapes as deliberately-unflagged live in
  `src/audit/subprocess-readiness-deadline.test.ts` ("D4 pair (a)" / "D4 pair
  (b)"), so a future heuristic expansion has to consciously edit a failing
  fixture rather than silently regress one of the two legitimate files.

## Guardrail

| Surface    | Contract                                 |
| ---------- | ---------------------------------------- |
| Audit      | `wp audit subprocess-readiness-deadline` |
| Guardrails | included in `wp audit guardrails`        |
| Scope      | affected-safe (per-file shape scan)      |

### Opt-out

```ts
// subprocess-readiness-deadline-allow — proves the supervisor's own idle deadline fires
async function waitUntil(...) { ... }

// or once per file:
// subprocess-readiness-deadline-allow-file — genuine subject-under-test the shape heuristic misclassifies

// subprocess-cleanup-before-close-allow: child cannot access the removed resource
```

Reserve the opt-out for a genuine subject-under-test case the shape heuristic
still misclassifies. It is not a way to keep a readiness-race deadline —
convert the test first.

## Related

- Implementation: `src/audit/subprocess-readiness-deadline.ts`
- Diagnosis and incident history: `no-timeout-as-fix.md`
- Sibling guardrail this mirrors: `test-scan-perf.md`
