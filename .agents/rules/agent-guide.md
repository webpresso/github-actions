---
trigger: glob
globs: schema/**/*.yaml,**/*.ts,**/*.tsx,legacy task-runner file
---
# Agent Rules

> Generic agent rules for a monorepo using webpresso. Cross-platform rules live
> in `AGENTS.md` (auto-loaded); the repo rules this guide points at are named
> where they apply.

## Entity / Schema System (YAML SSOT)

If your project uses a YAML-declared entity / schema system:

- **Source of truth**: `schema/*.yaml` (or `entities/*.yaml`)
- **Entity name = filename** (e.g., `agent_tasks.yaml` → `entity: agent_tasks`)
- **DB table preserved** via an explicit `database.table` field
- **Leading `_` = external** (skipped in compilation)
- **Never edit compiled metadata** directly

## Before Modifying Entities

- Validate with your repo's schema-check recipe (runs static + runtime checks)
- Dry-run compile before apply

## Field Types (Typical)

`text`, `text[]`, `integer`, `bigint`, `boolean`, `timestamp`, `date`, `jsonb`,
`numeric`, `uuid`

## Reference Format

```yaml
references:
  table: projects
  column: id
  onDelete: cascade
```

## Naming Convention

Entity / table prefixes carve out domains. Typical examples:

| Prefix           | Domain                                          |
| ---------------- | ----------------------------------------------- |
| `agent_*`        | AI Agent personas, scheduling, suggestions      |
| `ai_*`           | AI Agent sessions and usage tracking            |
| `billing_*`      | Billing, invoices, and ledger                   |
| `blueprint_*`    | Blueprint definitions and execution             |
| `deployment_*`   | Deployment management                           |
| `meta_*`         | Platform metadata (entities, fields, roles)     |
| `notification_*` | Notification system and preferences             |
| `project_*`      | Project-level resources and configuration       |
| `task_*`         | Task tracking, labels, and analysis             |
| `user_*`         | User profiles, activity, and preferences        |
| `workflow_*`     | Workflow definitions, execution, and scheduling |

Adapt the prefix list to your domain; the rule that matters is that the
prefix → domain mapping is stable and checked in.

## Import Aliases (`#`)

**Universal `#` import aliases are configured across the monorepo.** `#` maps to
`src/` for packages and `app/` for pages apps; `./` stays for same-directory
imports, and `vi.mock()` paths use `#` so the mock resolves the module id the
source imports.

`#` is a Node.js **subpath import**: it resolves through the _declaring_
package's `package.json` `imports` field, so it still resolves when another
package typechecks this one's source — which TypeScript `paths` (`~/`) do not. A
package therefore carries both halves: `"imports": { "#*": "./src/*.ts" }` in its
own `package.json`, and `"paths": { "#*": ["./src/*"] }` from the
`@webpresso/app-config` tsconfig preset. Packages export source directly
(`exports` pointing at `./src/*.ts`), `paths` values stay relative with no
`baseUrl` (removed for TS7 / tsgo), and vitest and vite resolve `#` at runtime
through the `vite-tsconfig-paths` plugin.

The banned forms (`../`, `../src/`, cross-package relatives, relative
`vi.mock()`) and the lint rules and write-time hooks that enforce them are in
[repo-restrictions.md](repo-restrictions.md) § Import Path Restrictions. Package
boundaries, the export contract, and ESM are in
[package-conventions.md](package-conventions.md).

## Isolated Validation for Structural Changes

**Before modifying infrastructure, bundler config, or cross-package resolution
in production packages**, validate the change in the smallest affected
package first.

- **Use a narrow scope**: prefer the smallest package that exercises the
  target behavior.
- **Use it to**: test build-tool upgrades, plugin compatibility, module
  resolution changes, new export conditions, and `#` alias behavior in
  isolation.
- **Why**: production packages have large module graphs and long startup
  times, so isolating the change first keeps debugging cost bounded.

Related bars rather than restatements of them, because each one is enforced
elsewhere:

- The compiler version itself is pinned, not chosen per change — see
  [typescript-version.md](typescript-version.md).
- A change that **relocates** code between packages instead of changing it owes
  byte-identity and mutation-score evidence, not this section's smoke check —
  see [extraction-parity.md](extraction-parity.md).
- Enabling-layer infrastructure delivered through a blueprint needs a
  product-wedge anchor before the work starts — see
  [blueprint-scoping.md](blueprint-scoping.md).
- A change to an MCP tool's description or schema is held to the reviewed
  tool-surface baseline — see [mcp-surface-budget.md](mcp-surface-budget.md).

## Repo Restrictions

See [repo-restrictions.md](repo-restrictions.md) for the complete enforcement
guide — how to add new restrictions via linter plugins, hooks, and agent
instructions.

## Deterministic External Boundaries

When code talks to an external boundary — subprocesses, sockets, workers, HTTP
services, WebSocket handshakes, file-system locks, or polling-based readiness
checks — the behavior must be deterministic.

### Rules

- **Every external async boundary must have an explicit deadline or bounded
  polling policy.**
- **Timeout ownership belongs to the caller or config layer**, not hidden
  transport internals.
- **Prefer `withDeadline` from `src/async/deadline.ts`** over ad hoc
  `Promise.race(...)`, `Date.now() + timeoutMs`, or local timeout wrappers.
  `pollUntil` is not in this repository.
- **Use fake timers for timeout unit tests** and attach rejection handlers
  before advancing timers.
- **Use real timers only for runtime integration tests** where the goal is to
  prove actual subprocess, socket, or network behavior.
- **A module-constant deadline gets an injectable seam** so a timeout test can
  be driven deterministically, with the module constant as the production
  default — see [no-timeout-as-fix.md](no-timeout-as-fix.md).

A deadline that expires is a diagnostic, never a prompt to raise the bound — the
policy is [no-timeout-as-fix.md](no-timeout-as-fix.md), and `*.subprocess.test.ts`
wait helpers additionally must not carry hand-tuned wall-clock readiness
deadlines ([subprocess-readiness-deadline.md](subprocess-readiness-deadline.md)).

### Anti-patterns

- Inline `Promise.race([work, timeoutPromise])` helpers duplicated per package
- Unbounded `while (...)` polling loops driven by `Date.now()` arithmetic
- Environment-variable-only timeout policy for library code
- Timeout tests that rely on wall-clock sleeps when fake timers would prove
  the same behavior faster and more reliably

### Hook and discovery-specific requirements

These are repository-local and already carried by surfaces a session always
receives, so this guide only points at them:

- **Path-stable generated hook commands, repair at the owning scaffolder, and
  bounded discovery that degrades to partial results + warnings** — `AGENTS.md`
  § Implement and § Repo-specific customizations.
- **Formatting is repo-owned** (`wp format` / `wp format --check`, never the
  formatter binary directly) — `AGENTS.md` § Repo-specific customizations.
- **Hook/tool denials are routing feedback**: switch to the named facade rather
  than retrying the raw command — `AGENTS.md` § Implement. A `repo_lookup`
  denial means start a debug/verification turn before mutation; never toggle the
  guard off to retry a raw CLI command.
- **Hook ownership, bounded hot-path work, and the timeout invariant** —
  [hook-hot-path.md](hook-hot-path.md) and
  [no-timeout-as-fix.md](no-timeout-as-fix.md).
- **Blueprint drafts live on the `bp/<slug>` owner worktree, and document
  routing never provisions a missing owner** —
  [pre-implementation.md](pre-implementation.md) § Blueprint gate.

The MCP hatch is stated nowhere else, so it stays here in full:

- **Webpresso MCP hatch (artifact / process / session).** `wp mcp` is on the
  **source-first** lane (`bin/runtime-lanes.js`): wherever this checkout has
  TypeScript source it launches from source, so the server serves the source
  that checkout held when it launched — not live HEAD.
  After pulling MCP-related source (or after merge-cleanup fast-forwards),
  **reconnect** the webpresso MCP server. If the loading checkout has
  uncommitted source, **preserve that work first** (commit it, or copy it
  aside) before you deliberately commit or revert it: reconnecting alone does
  not clear it, and `review_gate` refuses to admit a review while it is dirty
  (see "MCP Runtime Source Admission" below). No
  runtime rebuild is involved, and no `pkill` is needed: every launcher layer
  owns its child's stdin, so a disconnect unwinds the whole chain when the host
  closes stdin; host-held chains that never close it leak, and are found with
  `wp mcp status|doctor`. Managed
  `wp hook` and `wp hooks doctor|status|dispatch` commands are also
  source-authoritative and fail closed; packed/source-absent consumers keep the
  shipped compiled runtime. Existing managed installations run exact `wp sync`
  and confirm doctor/status no longer reports a legacy projection.
  **One-time upgrade step:** chains started before this change ran no
  stdin relay, so quit and reopen each MCP host once to retire them — that is
  ownership-safe (a host closes only its own pipes and children), where a
  `pkill` pattern would both miss source-launched chains and kill other
  sessions' servers. Prefer structured `nextAction` from tools when present
  (`formatRuntimeStalenessNextAction` / land-policy § After merge). Prefer
  `session_*` / `pr_*` MCP tools when connected. If webpresso MCP is
  offline, a byte-capped read is admitted when its producer is in the closed
  producer table (`READ_STAGE_GRAMMARS` in
  `src/hooks/pretool-guard/dev-routing-bounded-read.ts`) or the existing read
  set (`git log`, `show`, `diff` and `grep`; `cat`; `grep`; `rg`), stderr is
  merged or discarded, and the line ends in a stdin-only `head -c N` within the
  diagnostic output limit (`DIAGNOSTIC_OUTPUT_LIMIT_BYTES`, 65536). Two
  conditions bind the producer. An `rg` stage carries `--no-config` first, so a
  `RIPGREP_CONFIG_PATH` file cannot restore `--pre`: plain `rg … | head -c N`
  is denied. A file operand of the table's file producers (`sed`, `head`,
  `tail`, `rg` over files) is an existing regular file outside `/dev`, `/proc`
  and `/sys`, with no `..`, `~`, variable or glob. A relative operand is
  admitted only where the host passes a tool cwd; otherwise use an absolute
  path. The summary forms (`git diff`/`show` with `--stat` or `--name-only`,
  `git log --oneline -n N`, `head -n N file`) stay admitted without a byte
  cap. Counted closed-grammar format logs
  (`git log -n N --format=<hash/date placeholders>`) are also admitted. A
  leading environment assignment, or a shell-state statement in the same
  command, voids admission. A denied read in an admitted
  family prints a byte-capped remedy that the guard admits. The minimum runtime
  is the first wp release after 0.0.16; agents on an older installed runtime
  still see the old guard.
  A compiled-runtime staleness warning concerns the hook lane and consumer
  installs, not MCP; treat it as rebuild-for-hooks, not “hooks broken.”

## MCP Runtime Source Admission

`review_gate` owns source-runtime admission. A source-loaded MCP server pins
its checkout and `git rev-parse HEAD` **before registering tools**, then
re-observes the source-filtered tracked tree before it retains a review.

- **A source carrier is not live freshness.** Source-first launch fixes the
  bytes at startup; it is not hot reload, and descriptor digests are not
  implementation identity.
- **Dirty source refuses; dirty authoring data does not.** Blueprint, docs and
  changeset edits stay admissible. A changed loading path does not.
- **Recovery, in order:** **preserve local work first**, then commit or revert
  the source checkout to a committed state, reconnect the MCP server through
  that checkout, then retry the **identical** review subject. Reconnecting
  alone never clears uncommitted source, and nothing is replayed
  automatically.
- **Separate checkouts of the loaded project require their own runtime.** A
  source-loaded runtime reviews its own checkout, a Git-registered linked
  worktree of that repository, and consumer repositories proven to hold none of
  the loaded checkout's root commits. Any other checkout of the same project —
  a second clone, whatever its manifests or source paths say — must reconnect
  through its own runtime before retrying the identical subject. A shallow
  loaded checkout, a shallow target, or any unprovable reading refuses the same
  way.
- **Custody is unchanged.** The gate still blocks for its 240-second window and
  hands off to `review_gate_wait`; a pre-admission cancellation refuses
  without gaining authority over already-retained review work.

## Network Resilience

Retry logic belongs in the **HTTP / data-access layer**, not in React hooks
or components.

- Put retries in the function that makes the network call, not in
  `useCallback` or `useEffect`.
- Stacking retries at multiple layers creates cascading delay budgets and
  uncoordinated retry storms.
- Use `sleep` and `isRetryableError` (or equivalent) from your shared
  utilities — never roll a raw
  `new Promise(resolve => setTimeout(resolve, ms))`.
- Retry only idempotent, retryable error codes (ECONNREFUSED, ETIMEDOUT,
  ECONNRESET). Non-retryable errors (4xx, auth) must break immediately.

## Environment Variables & Secret Injection

Runtime environment variables and secrets are **never** stored in `.dev.vars`,
`.env` files, or any file on disk. They are resolved at runtime by the repo's
secret-bearing wrapper (`wp secrets doctor` / `wp secrets run`, backed by
Doppler, 1Password, AWS Secrets Manager, or equivalent) — the prohibitions and
the wrapper are stated in `AGENTS.md` § Safety boundaries.

- If required env vars are missing at runtime, the fix is to run the command
  through that wrapper, **not** to create config files or ask the user to
  export them by hand.
- Treat the active secret manager as one implementation under an abstraction,
  not a repo-wide hardcoded assumption.
- Doppler config names follow `secrets-environment-standard.md` (`dev`,
  `preview`, `prd`; no staging).
- **Never cache credentials to disk for performance.** Source-of-truth tools
  (`gh auth token`, `op read`, `doppler secrets get`, `aws sts ...`) are fast
  enough; `~/.cache/`, `~/.config/<tool>/`, and `/tmp/` are still disk. If a
  per-shell fork is too slow, the fix is upstream (lazy resolve, daemon).
- Publishable tarballs are public disclosure surfaces:
  [public-package-safety.md](public-package-safety.md).

### Never ask the user to mint or hand over a credential

A privileged operation blocked by authentication is a blocker to report, not a
prompt for a secret. **Never ask the user to create, retrieve, paste, type, or
install a credential value for the agent** — an API token, personal access
token, "automation" or 2FA-bypass token, one-time password, password, private
key, or credential-store contents. Do not ask for a one-time code in chat: it
transits the model provider, and the agent has no safe way to hold it. Do not
ask the user to write a token into `~/.npmrc`, `~/.config`, `.env`, or any file
the agent reads.

Minting a bypass credential is specifically forbidden. A token that exists only
so the agent can skip a 2FA challenge trades the user's account security for the
agent's convenience and turns a leaked session into a standing
publish/deploy/delete credential. "It would let me finish the batch" is not a
reason.

Use the first path that applies instead:

1. An existing least-privilege credential the repo's sanctioned tooling already
   resolves (`wp secrets run`, CI OIDC/trusted publishing, the host CLI's stored
   login). Reading it through that tool at use time is not "asking for a
   secret"; caching it to disk still is.
2. An interactive approval the user completes in their own browser, where the
   tool stores the credential and the agent only relays a public device code or
   URL (for example a `gh auth refresh` device flow). The agent must never
   receive the secret.
3. Narrow, split, or defer the operation so it needs no privileged write.
4. Stop and report the blocker, naming the smallest human action needed.

Never print, read into context, echo, or persist a secret value; redact it at
every boundary. If a tool's only documented path requires the agent to hold a
long-lived bypass credential, that is a blocker to report — not a step to
request.

## File & Path Rules

### Scripts Location

- **Never** create a root-level `/scripts/` folder if the repo has a
  dedicated command/runtime surface (e.g. `src/ci/`, `src/audit/`, or a
  repo-owned scripts package).
- All scripts go in the dedicated scripts package.
- Run with the repo's script-runner recipe.
- Do not vendor or side-download an upstream CLI to get the job done; when a
  managed binary is warranted, [managed-tool-binaries.md](managed-tool-binaries.md)
  decides between embedding it and leaving the install to the host package
  manager.

### Executable Path Anchors

**Never** hardcode a relative filesystem path — `resolve(import.meta.dirname,
'../..')`, `join(__dirname, './x')`, `new URL('../x', import.meta.url)` — in
executable code or config; derive from a repo-provided or runtime-provided
absolute anchor instead. The banned forms, the lint rules that catch them, and
`wp audit absolute-path-policy` are in
[repo-restrictions.md](repo-restrictions.md) § Hardcoded Relative Filesystem
Paths in Executable Code / Config.

### Local Container Mounts

- **Never** bind-mount a managed worktree, the primary checkout, or any path
  you must later delete into a container served by Docker Desktop on macOS.
  Copy-stage instead, and refuse-and-defer when cleanup is refused because host
  files are held — see
  [docker-host-path-mounting.md](docker-host-path-mounting.md).

## Commit messages

Prefer subjects that name area and intent (see `AGENTS.md`); avoid opaque
one-word subjects for platform-wide changes.

## E2E Coverage Contract

When changing or adding a user-facing feature, agents must classify browser
coverage explicitly instead of treating all Playwright tests as
interchangeable.

### Suites

- a real critical-path journey suite (or equivalent): persisted user
  workflows.
- a smoke/canary suite: route health, accessibility canaries, quarantined
  flows, and non-persistent checks.
- Sibling feature suites (e.g. `admin/`, `notifications/`): domain-specific
  browser coverage that still must follow the same realism rules.

### When a new feature needs a journey test

Add or extend a journey-grade E2E test when the change affects any of these:

- creation, update, delete, or role/permission changes
- multi-step wizards or workflows
- persistence after reload or re-entry
- list-to-detail-to-save flows
- auth, session, consent, analytics, or redirect behavior
- user-visible error recovery on a critical path

### When smoke coverage is enough

Smoke-only coverage is acceptable for:

- route availability
- access control canaries
- accessibility checks without mutation
- temporary quarantine coverage for product paths that are not yet viable as
  real journeys

Smoke coverage must not be counted as equivalent to journey coverage.

### Journey rules

- use real browser login and Playwright `storageState`; do not use cookie or
  session injection
- reach pages through visible UI navigation when that is part of the real path
- mutate state through the UI or real browser-origin requests only
- verify persistence after reload, revisit, or downstream navigation
- fail on visible backend errors instead of treating them as alternate success
- do not use in-test `skip` for required seed data
- do not claim an E2E feature is complete until focused checks and the full
  `journeys` plus `smoke` suites are green through the repo's task runner

### Forbidden shortcuts for browser tests

- synthetic analytics or DB inserts for the behavior under test
- direct-detail URL bypass when a visible list or CTA is the real path
- API or database cleanup standing in for the action being tested
- assertions that only prove a modal opened, a request fired, or a placeholder
  rendered

### Manual verification is not a deliverable

A blueprint task whose acceptance criteria says "manually verify in the
browser", "open the page and confirm", or equivalent is **incomplete**. Human
click-through verification degrades immediately: it is not repeatable, not
regression-safe, and cannot be run in CI.

**Rule**: if the only way to verify a task is to open a browser and look at
the page, write a Playwright E2E test instead. The test becomes the
acceptance evidence.

When you encounter this during blueprint execution:

1. Identify the page, route, or user interaction the manual step describes.
2. Write a `journeys/` or `smoke/` spec that automates that check.
3. Replace the manual acceptance item with a reference to the new spec file.
4. Mark the task done only after the spec is committed.

This also applies retroactively: if a blueprint task already marked `done`
has only manual evidence, raise it as a gap and add the missing spec.

### Coverage audit checklist

Before adding or reviewing browser coverage for a feature, verify these in
order:

- identify the real browser entrypoint from visible shell navigation, header
  CTAs, or in-product links
- confirm whether the surface uses real backend state or only local/mock data
- classify the surface as `journey`, `smoke`, or `not-yet-journeyable`
- if the route is backed by mock data or local-only state, do not fake a
  persisted journey; prefer integration tests and document the product gap
- if the route is read-only and already covered by adjacent journeys, prefer
  smoke or route-health coverage over shallow duplicated journeys

### Verification for shared E2E changes

If you touch shared E2E auth, setup, runtime-state wiring, or other
cross-suite infra, do not stop at a focused spec.

- run the focused spec you changed
- run the full `journeys` suite
- run the full `smoke` suite
- run the relevant typecheck or targeted test command for touched app
  packages

## Test Organization (Colocated Pattern)

**Policy**: tests live next to the source files they test, and the filename
carries the suite level — `*.test.ts`, `*.integration.test.ts`, `*.e2e.test.ts`,
or the `*.subprocess.test.ts` suffix when the test shells out to a real process.
The suffix rules, strict assertions, and no checked-in `.skip`/`.only` are in the
always-on [ts-coding-conventions.md](ts-coding-conventions.md) § Tests.

- **`__tests__/` directories are prohibited**, and a pre-commit hook refuses new
  ones. `src/__fixtures__/` holds test data and `src/test-helpers/` holds shared
  test utilities.
- Playwright browser specs are `*.spec.ts` (e.g. `login.spec.ts`); vitest
  discovers the colocated `**/*.test.{ts,tsx}` files without configuration.
- A test that walks the whole repository, or that waits on a hand-tuned
  wall-clock readiness deadline, is banned for what it costs the lane rather
  than for what it asserts: see [test-scan-perf.md](test-scan-perf.md).

## Stryker mutation dry-run exclusions

`vitest.stryker.config.ts` spreads `SUBPROCESS_SUFFIX_GLOBS` from
`src/test/lane-globs.ts` into `exclude`, so a subprocess-heavy test is excluded
by suffix glob rather than by a hand-maintained per-file list.
`SUBPROCESS_TEST_FILE_SUFFIXES` is the closed set `*.integration.test.ts`,
`*.e2e.test.ts`, `*.subprocess.test.ts`, and the suffix **is** the
classification: give a heavy test the one matching what it spawns, renaming one
that carries none — see the `*.subprocess.test.ts` convention in
[ts-coding-conventions.md](ts-coding-conventions.md) § Tests — and confirm the
suite still passes with `wp exec vitest run --config vitest.stryker.config.ts`.
