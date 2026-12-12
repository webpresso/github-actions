---
trigger: glob
globs: >-
  **/*.subprocess.test.ts,**/*.integration.test.ts,**/*.e2e.test.ts,src/test-helpers/**
---
# Subprocess test admission

The `*.subprocess.test.ts` suffix (and `.integration` / `.e2e`) says _where_ a
test runs. This rule says _when a test may spawn a real process at all_.

Spawning a real process is right when the **process boundary is the subject**
of the test. Spawning to reach decision logic that could be called in-process
is the expensive way to test that logic. Measured 2026-10-22, the subprocess
lane held 663 files and 39.8 minutes of serial time, about 85% of the whole
suite. 332 of those files create real git repositories and 107 start the
public `bin/wp` launcher, which costs 0.3-1 s per cold start.

## The rule

A file in the subprocess lane must be one of the following:

1. **Boundary subject.** The file proves a behaviour that only exists across a
   real process boundary. The subjects are:
   - `signals`: signal delivery, signal-derived exit codes, graceful shutdown.
   - `process-custody`: spawn, reap, orphaned or detached descendants, and
     process-tree kills.
   - `hooks`: git hooks or agent-host hooks run by the real host.
   - `launcher`: `bin/wp` resolution, environment propagation, and the argv and
     stdio contract of the public launcher.
   - `locks`: cross-process locks and leases contended by real processes
     (sqlite, lockfiles, flock).
   - `fs-atomicity`: cross-process filesystem atomicity, such as rename races
     and concurrent writers.
   - `ipc-protocol`: stdio or IPC framing with a real peer, such as the MCP
     stdio server or an app-server child.
   - `external-tool`: the real behaviour of a tool this repository does not
     own (git plumbing output, `tsc`, `gh`), where a fake would only restate
     our assumptions about that tool.
2. **Command smoke.** At most one end-to-end case per public command, proving
   that the command is wired from `bin/wp` to its handler. Variants of that
   command's behaviour do not get their own smoke.

Every other case runs in-process and injects the port it would otherwise
reach through a process: a command runner, git client, clock, filesystem, or
network transport.

## How to inject the port

- Give the production entry point one optional port parameter that defaults to
  the shared implementation. Production callers pass nothing.
  Reference: `buildStatusSnapshot` in `src/status/snapshot.ts` takes an optional
  `runCommand`. Its decision cases run in memory, and one `wp pr merge` smoke
  keeps the public wiring. The file went from 18 s p50 and 29 s p95 under load to
  0.1 s in-process plus one 2-3 s smoke.
- Answer both transports from one model. The in-memory runner and the smoke's
  fake executable read the same fixture model, so the two cannot drift apart.
- Pin the fake to the real contract where the contract has edges. When the
  real runner has overflow, exit-code or deadline behaviour that the logic
  reads, add one parity case that runs the real runner and the fake on the same
  input and compares what the logic sees.
- Replace real waits with an injected clock. See
  `subprocess-readiness-deadline.md` for the wait shapes that are already banned.

## Cost rules for the tests that stay

- Build fixtures once per file in `beforeAll` unless a case mutates the
  fixture. Prefer `createGitFixture` (it copies a template `.git`) over running
  `git init` and `git commit` for every case.
- Start `bin/wp` once per behaviour, not once per assertion. Assert several
  facts about one run instead of re-running the command per fact.
- Never raise `testTimeout` or `hookTimeout` to make a slow file pass. See
  `no-timeout-as-fix.md`.

## Declaring the subject

A file that stays in the subprocess lane names its subject in the first
docblock, using the subjects above. The form is
`@subprocess-subject <subject>: <detail>`. For a command smoke the detail is the
public command itself, `command-smoke: wp <command> [<subcommand>]`, and that
command may be declared by only one file in the tree:

```ts
/**
 * @subprocess-subject process-custody: the launcher reaps a detached grandchild
 *   after the parent exits.
 */
```

or, for a command smoke:

```ts
/** @subprocess-subject command-smoke: wp pr merge */
```

A file that cannot honestly name one of these subjects should be converted.
The declaration is also the reviewer's checklist item: a subject that the
cases do not actually exercise is a review finding.

## Enforcement

The per-file duration budget (`src/test/file-duration-budget.ts`) stops one
file from growing. It cannot stop the lane from growing by admission, because
most subprocess files are individually under budget. Admission is what this
rule governs.

- Now: authors and reviewers apply this rule. `ts-coding-conventions.md`
  § Tests sends authors here before they pick the suffix.
- Planned: a `subprocess-test-admission` audit requires the declaration on
  added and renamed subprocess-lane files, refuses a command smoke whose command
  another file already declares, and draws its subjects from one typed
  `as const` vocabulary. It is tracked by the `subprocess-lane-cost` roadmap.

## Why

- _Software Engineering at Google_, ch. 11: small tests are single-process with
  no blocking I/O. The target mix is roughly 80/15/5 unit, integration and
  end-to-end. A suite that is mostly end-to-end is the "ice cream cone"
  antipattern. <https://abseil.io/resources/swe-book/html/ch11.html>
- GitHub CLI tests commands in-process with an injected HTTP transport and keeps
  a small `testscript` acceptance layer for the real binary; remaining variants
  go to unit tests.
  <https://github.com/cli/cli/blob/trunk/docs/testing.md>,
  <https://github.com/cli/cli/blob/trunk/acceptance/README.md>
- git added a unit-test layer to its binary-driven shell suite, citing the
  per-test cost of spawning processes and error paths that were hard to reach
  through the binary.
  <https://github.com/git/git/blob/master/Documentation/technical/unit-tests.adoc>
- Cargo does test mostly through its real binary, but a native binary starts
  in milliseconds. Our launcher starts a TypeScript runtime in 0.3-1 s, so the
  same choice costs tens to hundreds of times more per case here.
