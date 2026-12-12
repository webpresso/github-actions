---
trigger: glob
globs: >-
  src/mcp/**,src/audit/mcp-surface*.ts,src/audit/context-footprint*.ts,src/context-footprint/**,src/cli/commands/bench/context-footprint*.ts,webpresso/ci/context-footprint-receipts.json,docs/mcp/**
---
# MCP Tool Surface Budget

wp's context cost is guarded in three layers. Each answers a different
question; never use one layer's number for another's claim.

1. **Wire proxy** — `wp audit mcp-surface` ratchets the bytes a client
   receives in the tool list.
2. **Live measured receipt** — `wp bench context-footprint` measures the input
   tokens wp adds to a fresh session on each host; `wp audit context-footprint`
   holds the committed receipts to a per-host budget.
3. **Doctor** — `wp doctor` reports when the user's Claude Code configuration
   makes the host load every tool definition upfront.

The three quantities are distinct and must never be conflated:

- **wire** — what the server advertises; the subject of layer 1.
- **projection** — what a host forwards into model context; per host, only
  known where a layer-2 receipt measured it.
- **measured** — observed tokens or bytes; only a run that actually observed
  them may be described as measured.

## Layer 1: the wire proxy

The audit records the wire surface as `kind: "proxy_only"` with basis
`model-context-proxy-not-exact-token-usage`. It is enforced by one audit
against one reviewed baseline, not a soft guideline.

- `src/audit/mcp-surface-baseline.ts` is the single source of truth: per-tool
  byte ceilings measured after zod→JSON-Schema projection
  (`projectToolInputSchema` / `toJsonSchema`), never raw zod internals.
- Its population is exactly the tools a server advertises (98 at the time of
  writing, including the 23 `blueprint_*` tools): `measureLiveAdvertisedMcpSurface`
  registers through the server's own registration path, and a test asserts
  the measured set equals the advertised set.
- `src/audit/mcp-surface.ts` holds the one comparator
  (`compareMcpSurfaceBudget`), one live-measurement helper
  (`measureLiveAdvertisedMcpSurface`), and the runner behind
  `wp audit mcp-surface`, the MCP `audit` renderer and tests. Do not add a
  second measurement path or duplicate the violation vocabulary.
- `descriptionCeilingBytes` and `annotationsCeilingBytes` are per tool and
  compared independently: shrinking one tool or component never pays for
  growing another. Aggregate growth is reported separately.
- No advertised description may exceed the host upfront limit of 4,096
  characters (Claude Code 2.1.322; see
  `docs/research/2026-11-12-mcp-description-host-limits.md`). The
  `description-over-host-limit` violation applies to every tool, with or
  without a baseline row, independent of recorded ceilings.
- Catalog additions and removals fail as explicit deltas; a missing baseline
  is an actionable failure, never an approval.
- CI never regenerates the baseline. Raising a ceiling or changing recorded
  bytes needs a commit the branch owns carrying
  `Mcp-surface-baseline: <reason>` naming the catalog delta and every raised
  ceiling. Prose in the PR or a linked document does not satisfy the audit.
- `mcp-surface` is `unscoped-by-invariant`: the catalog is cross-file, so it
  always measures the complete live surface, including under `--affected`.
  Never give it affected-file narrowing, per-file triggers, or a sample-based
  skip.
- Probes the runner uses for the rationale leg are bounded (positive
  same-call `timeout`) and fail closed: an unresolved diff is a violation,
  not a skip.
- The live surface has two load modes (compiled registry vs filesystem
  default in source checkouts); state which one a number came from. Drift in
  filesystem mode is reported by `tool_surface diagnostic` identity status,
  never silently accepted.

## Layer 2: the live measured receipt

`wp bench context-footprint --host <host> --mode live` runs off, on and
control arms on the host and records the outcome in
`webpresso/ci/context-footprint-receipts.json`. It runs locally only (`wp bench
context-footprint --host <host> --mode dry-run` offers this suite as a dry run). Method and per-host results:
`docs/research/2026-11-17-context-footprint-measurement-all-hosts.md`.

- Each host entry has two slots. `lastMeasured` is the last run that ended
  `measured`: samples, footprint, control delta, load proof, static surface
  fingerprint and loading key. `latestAttempt` is the most recent run's
  outcome and reason, whatever it ended in. A failed attempt never replaces
  or clears `lastMeasured`.
- The receipt prices the plugin, not the user's data. Every arm runs with
  `WP_STATE_ROOT` at an empty fixture directory, cleared after each sample,
  so the SessionStart shared-memory digest, session continuity and other
  state-derived context start empty. User memories add up to
  `MEMORY_CONTEXT_BUDGET_BYTES` (`src/hooks/sessionstart/memory-context.ts`)
  on top of the receipt; that ceiling, not the receipt, bounds them.
- A sample counts only content the host delivers once wp has connected. A
  host that sends its first request before MCP servers finish connecting
  undercounts by the server's tool names and instructions, so Claude Code
  arms connect blocking (`MCP_CONNECTION_NONBLOCKING=0`, bounded by
  `MCP_TIMEOUT`), and OpenCode arms measure a fresh session attached to their
  own `opencode serve` only after `opencode mcp list --server` shows wp
  connected (bounded gate). A slower server fails the load proof instead of
  measuring short.
- The fingerprint reuses layer 1's totals, the skill listing total and the
  host's instruction block length; it adds no measurement path.
- The loading key is a sha256 over the host's packaged startup configuration,
  the SessionStart text sources, and the MCP server instructions every host
  receives at initialize (`SERVER_INSTRUCTIONS`, read as a string value from
  its declaration in `src/mcp/server.ts`)
  (`src/context-footprint/loading-key.ts`). A change to the instructions
  alone therefore owes a re-measure; an edit elsewhere in the server module
  does not. A declaration the key cannot read as one string literal fails the
  audit rather than dropping out of the key.
- `wp audit context-footprint` reads `lastMeasured` only and fails on: a host
  with no entry, an unreadable receipts file, a footprint over budget,
  fingerprint growth past the larger of 5 % and 4,096 bytes, a changed
  loading key, or a measured host losing its receipt or numeric budget. A
  never-measured host, a failed `latestAttempt` and a receipt older than 90
  days are signals only.
- A repository that carries neither the receipts nor the budgets file, when
  the committed side carries neither either (the merge base with `--base`,
  else the committed tree at HEAD; an unborn HEAD carries none), has no
  measurement to guard: every host is a never-measured signal. Dropping a
  file the committed side carries, or a committed side that cannot be read,
  still blocks.
- A waiver has two halves, and neither counts alone. The committed half is a
  record in `src/context-footprint/budgets.json`, which survives a squash
  merge:
  - `remeasureWaivers.<host>`: `{ fingerprintTotal, loadingKey, reason }`,
    the exact surface that owes no re-measure; growth past its own bound or
    another loading key owes one again.
  - `receiptLossWaivers.<host>`: `{ reason }`, why a host that had a
    base-branch `lastMeasured` no longer has one. Only a record the losing
    branch adds or rewrites covers the loss; one inherited unchanged from the
    base explains an earlier loss and never covers a later one.
  - an `unmeasured` budget entry's `waiver` reason, why a measured host has
    no numeric budget (also required when a number turns unmeasured).
- The branch half is the trailer `Context-footprint-waiver: <host>: <reason>`
  naming that host. It is required on the branch that introduces or changes a
  record, and with the record it is the only way past a lost receipt or a
  downgraded budget. A trailer naming another host never counts.
- `Context-footprint-budget: <reason>` is the trailer for raising a budget.

## Layer 3: doctor

The `Claude Code tool loading` row of `wp doctor` resolves
`CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` and `ENABLE_TOOL_SEARCH` by Claude
Code settings precedence and names the cost and the setting when deferred
loading is off. It reports and never edits host settings.

## Measurement truth

Token and cost language follows
[`evidence-discipline`](./evidence-discipline.md): estimated tokens name the
tokenizer, version and input; dollar claims need actual metering. A per-host
figure needs a layer-2 receipt for that host; otherwise state it as
unmeasured.

Tuning documentation and the plugin submission checklist live at
`docs/mcp/wp-tool-surface-diagnostic.md` and
`docs/mcp/plugin-submission-checklist.md`.
