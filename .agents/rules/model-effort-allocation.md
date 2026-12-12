---
trigger: glob
globs: blueprints/**,catalog/agent/**
---
# Model and effort allocation for multi-agent runs

An orchestrator that spawns subagents makes an allocation decision whether or
not it notices. The default answer — hand every executor whatever model and
effort the orchestrator itself happens to be running — is wrong in both
directions at once: scouts and log readers burn a frontier tier, and the one
genuinely hard task gets the same budget as the mechanical ones.

**Allocate model tier and reasoning effort per task, before spawning.**

This rule owns the allocation half only. `parallel-orchestration-quota.md` owns
the orchestrator/executor split, brief scope, quota routing across hosts, and
review/CI cost; it is not restated here. Read both.

Applies to **every** multi-agent run: `ultragoal`, `autopilot`, `team`,
`delivery-program`, outside-voice review fan-outs, and ad-hoc subagent dispatch.

## Iron law: every spawn names its model and its effort

> **Every spawn sets both model tier and reasoning effort explicitly, chosen
> for that task. Never inherit them.**

This covers every subagent, workflow agent, background session and executor
dispatch, in this repository and in every repository `wp setup` installs these
rules into. Omitting either field is not a neutral default. The spawn inherits
the orchestrator's own model and effort, and an orchestrator usually runs at the
top tier, so an omitted field is the most expensive choice available, made
without a reason.

- **Mechanical, waiting or read-only work** (PR plumbing, CI waits, status
  checks, enumeration, verification reruns) gets the cheapest class that can do
  it, at effort low.
- **Judgement edits against a settled design** get the mid tier at effort
  medium.
- **The top tier and effort high** need the recorded reason described under
  [Effort rules](#effort-rules).
- Where a host spawn surface has no model or effort field, say so in the brief
  and name the class the task should get. Do not treat the missing field as
  permission to inherit silently.

Choosing the cheapest adequate class is the point. A task the mid tier finishes
correctly is a wasted top-tier spawn.

## Verify the route, not the requested name

A model name in a brief is a request, not a fact. Between the spawn and the
model that answers it sit host defaults, alias maps, gateways, and local model
servers. Any of them can remap a requested name to a different model, or fall
back silently when the requested one is unavailable. The executor that runs is
whatever the route resolved to, not what the brief said.

**Resolve the route from a live authority, then record what you observed.**

- **Resolve live where a catalog exists.** Prefer the host's own model
  enumeration, or the configuration that owns model identity for that host,
  over memory, an old brief, a transcript, or a copied id. On an ollama-backed
  box, [`ollama-model-roster.md`](./ollama-model-roster.md) is the sanctioned
  class→id lookup; other hosts expose an equivalent catalog or CLI enumeration.
  A catalog or configuration establishes which routes exist and which was
  requested — never which one a specific invocation took.
- **Configured identity is intent, not proof.** A configuration file states
  what the operator asked for. It cannot prove what a gateway, alias map, or
  local server actually selected or served.
- **Observed route is the evidence.** Accept only an invocation-bound signal
  that names the model this specific invocation selected or served: dispatch or
  session metadata, or a gate that reports its own selection. A live catalog or
  roster lists possible routes and is not evidence of what an invocation
  actually selected; neither is a requested name echoed back. Where a gate owns
  route selection, its reported selection is the signal — do not probe around
  it. A run that reports only the requested name or only a catalog has verified
  nothing.
- **Label an unverified route explicitly.** When no observed-route signal is
  available, say so — "route unverified", with the reason — in the brief,
  report, or PR disclosure. Never restate the request as the outcome.
- **Stop when the tier carries the result.** If correctness or a one-way
  decision depends on the requested tier — protocol or wire-format work,
  security posture, an irreversible migration, or a claim that a review ran at a
  given tier — an unverified route is a blocker to surface, not a detail to
  assume. Cheap, reversible work may proceed only with the unverified status
  disclosed. That tolerance never extends to an explicit operator model
  constraint: reversibility does not relax a stated requirement, so honour it or
  escalate the conflict rather than substituting a different route for
  convenience.
- **An operator constraint outranks allocation convenience.** When the operator
  names a model, tier, or route, that is a constraint on the outcome, not a
  suggestion to re-tier. Do not reinterpret it down to a cheaper class, and do
  not let an unverified or fallback route stand in for it.
- **Report a fallback; do not hide it.** When the route resolves to a different
  class than requested, name the class that actually ran and re-judge whether
  its result is trustworthy at that tier.

## Credentials, configuration, and attestation boundaries

- **Never expose credentials.** Do not print, read into context, or persist
  tokens, API keys, auth headers, or credential-store contents while resolving
  or probing a route.
- **Never mutate the operator's routing configuration.** Gateway alias maps,
  local model-server configs, and host model settings belong to the operator.
  Report a mismatch and let a human change it; do not edit global config to make
  a requested name resolve.
- **A gateway label is gateway-reported, not upstream attestation.** A success
  response, an alias, or a selected-route label from a gateway proves what the
  gateway reports about its own dispatch; it is not independent proof of the
  identity of the upstream model that served it. Describe such labels as
  gateway-reported, never as upstream attestation, and never claim a provider
  attested to a route the gateway merely labeled.

## Allocate on ambiguity, not on size

Size is the tempting proxy and it is the wrong one. A forty-file mechanical
rename is large and unambiguous; a six-line change to a wire format is small and
one-way. Ambiguity is what a stronger model actually buys down:

- **How many defensible answers are there?** One → cheap tier. Several, where
  picking wrong is expensive to undo → top tier.
- **Does failure announce itself?** Mechanical work either compiles and passes
  or it does not, so it degrades gracefully at a cheap tier. Design judgement,
  protocol shape, and security posture fail silently and pass every check.
- **Is the diagnosis already in hand?** A task briefed with its root cause is a
  cheaper task than the same diff briefed as a symptom.

If you cannot name the ambiguity, you are looking at a cheap-tier task.

## Tier map

Host-aware, and deliberately expressed as classes rather than model ids.
**Never hardcode a model id in a brief, plan, rule, or skill** — the ids move
faster than the prose does, and the stale copy is the one an agent reads. The
one sanctioned exception is [`ollama-model-roster.md`](./ollama-model-roster.md):
on an ollama-backed box it is the dated, script-refreshed id-resolution surface
that turns a class into a concrete registry id. Treat it as the lookup this
rule points at, not as a violation of the ban — and resolve from it, never from
memory or from older documents.

### Claude hosts

| Class                                  | Use for                                                                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Top tier (opus-class), effort high     | Reasoning-bound work: deep implementation, debugging with an unclear repro, adversarial verification, final synthesis and judging |
| Mid tier (sonnet-class), effort medium | Standard implementation against a settled design, procedural PR operations, doc and transcript analysis                           |
| Mid tier at effort low, or haiku-class | Scouting, log reading, enumeration, grep-and-report, mechanical cleanup                                                           |

**Premium and experimental tiers (e.g. the Fable class) are orchestrator-only
and are never fanned out.** Their job is the one-way-door judgement an
orchestrator makes once, not execution replicated across N lanes. Fanning one
out multiplies the most expensive tier by the concurrency budget, which is the
single largest cost mistake available in a parallel run.

### Codex hosts

Map the same three classes onto the **reasoning-effort levels** (high / medium /
low) of the operator's configured model. The identity of that model belongs to
the configuration, not to this document: read `~/.codex/config.toml` (`model`)
and `CODEX_REVIEW_MODEL`.

### OpenCode outside voices

Resolve model ids **live from the host catalog** via bare `opencode models` when inspecting locally, or omit `provider`/`model`/`effort` and pass `caller_model` so `wp review gate` resolves the route automatically. Live resolution is already shipped and drift-gated; a hardcoded id in a brief defeats it. The outside-voice contract lives in the [`opencode` skill](../skills/opencode/SKILL.md); follow that skill and do not restate model lists here. Account selection is availability-aware
(first non-suppressed account in canonical id sort). The review gate reads that
selected account's usage, and Codex's rate limits, once at dispatch and skips a
`limited` provider until its reset (`src/review/gate-quota-observer.ts`); before
any fan-out, read the same pass once with `wp review quota --json`. Account
rotation and usage-weighted account choice stay with
`quota-and-purpose-routing-policy` (blueprint in SQLite / Platform).

### Automatic reviewer selection (`wp review gate` with `caller_model`)

The gate picks the reviewer in this order, each input from one source:

1. **Deny list**: the empty product default in `src/review/model-catalog.ts`
   plus the operator setting `WP_REVIEW_DENY_MODELS`, comma-separated
   `provider:model` or `provider:prefix*` entries with `*` for any provider,
   for example `WP_REVIEW_DENY_MODELS="codex:<model-prefix>*,*:<model-id>"`.
   The same predicate refuses a denied explicit `--provider`/`--model` pin,
   naming the entry and its source; an allowed pin is never rerouted.
2. **First-party review rank**: only flagship and one-below Claude, Codex and
   Antigravity rows the login can run (`current`, or `unlisted` when named by
   `CODEX_REVIEW_MODEL`, `CLAUDE_REVIEW_MODEL` or `ANTIGRAVITY_REVIEW_MODEL`);
   the frontier gating class is never auto-routed (`src/review/model-catalog.ts`).
3. **OpenCode Go catalog and data policy**: the documented catalog on a 24-hour
   cache, falling back to the committed snapshot; models that train on prompts
   or lack zero-data-retention are excluded, and a newly listed model joins at
   tier 2 (`src/review/opencode-go-catalog-reader.ts`).
4. **Quota and cooling**: one dispatch-time pass over the selected OpenCode Go
   account and Codex (`src/review/gate-quota-observer.ts`) and the cooling store
   (`src/review/availability.ts`); only a `limited` reading removes a route.
5. Capability floor, family independence, the measured-quality tie-break inside
   one tier (`src/review/reviewer-quality.ts`, `wp review scoreboard --by-reviewer`),
   cost, then id.

The routing line in the gate issues records the catalog source, digest and
artifact path and each quota reading, so a decision can be replayed.

### Antigravity hosts

Map the three classes onto Antigravity's subagent models and reasoning effort:

| Class      | Subagent model (`Model` parameter) | Reasoning effort / Use for                                                                                                     |
| ---------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Top tier   | `pro`                              | Reasoning-bound work: deep architecture, security containment, multi-subsystem debugging (`effort: high` with recorded reason) |
| Mid tier   | `flash`                            | Standard implementation against settled designs, procedure execution, doc generation (`effort: medium`)                        |
| Cheap tier | `flash_lite`                       | Scouting, log reading, grep enumeration, verification reruns (`effort: low`)                                                   |

## Effort rules

- **Effort follows ambiguity, not volume.** A bounded mechanical step gets low
  effort even when it is large. Raising effort on a task with one defensible
  answer buys latency and tokens and nothing else.
- **Effort `high` requires a recorded reason.** Naming the ambiguity that
  justifies top tier is the reason; escalating without recording one is the
  volume-driven allocation this rule rejects. `src/mcp/tools/review-gate.ts`
  enforces this directly — its MCP schema refuses `effort: high` without
  `effort_reason`, and the reason is written to the review ledger. Every other
  high-effort allocation records its reason the same way, in the brief or the
  spawn call.
- **Verification gets at least the effort of the work it judges.** A reviewer,
  adversarial critic, or judge running below the tier that produced the artifact
  is a rubber stamp with a cost attached.
- **Synthesis is reasoning-bound.** Merging N executor reports into one verdict
  is where the contradictions surface. It is not the cheap step it looks like.
- **Re-brief before re-tiering.** When an executor fails, first ask whether the
  brief was ambiguous. Escalating the tier on an under-specified brief buys a
  more confident wrong answer.

## Concurrency shape

Allocation and scheduling are the same decision. When two lanes contend on one
resource — the same stash stack, the same managed config file, the same
review-provider quota, the same hot file — **chain them into one serialized
agent rather than spawning both and adding a barrier.** A barrier costs one
lane's context to discover the contention and another to resolve it; a single
agent holding the resource end to end costs neither.

Keep genuinely independent lanes parallel. Contention is the reason to
serialize; caution is not.

## Spawn tax: fan-out width is a cost of its own

Every spawn pays a fixed context baseline before it does any work. The host
injects its instruction surface and every tool schema into each new context, and
parallel spawns cannot share a prompt cache, so each one pays full cache
creation. Measured on 2026-11-05 in this repository, for a Claude Code workflow
agent asked only to reply `ok`:

| Agent type                                                | Tools loaded | Cache creation per spawn |
| --------------------------------------------------------- | ------------ | ------------------------ |
| default (inherits the full host surface, wp MCP included) | 145          | 143,734 tokens           |
| tool-restricted (`scout`, `explorer`, `code-reviewer`)    | 3–4          | about 45,500 tokens      |

The wp MCP schemas alone are about 130 KB (94 tools), and always-on rules plus
memory are about 110 KB. A 50-agent default fan-out spends about 7.5M tokens on
baseline alone, whatever tier it runs.

Tier choice lowers the price per token; it does not remove the tax. So:

- **Use the narrowest tool-restricted agent type.** Read-only enumeration,
  triage and status work runs as `agentType: 'scout'` (Read, Grep, Glob, Bash)
  or `'explorer'` (no shell). That cuts the baseline by about 70%. Spawn a
  default agent only when the task needs MCP tools or edits.
- **Batch mechanical items per agent.** Enumeration, triage, status checks and
  other per-item read-only work go five to ten items per agent, not one agent
  per item. Give the batch one structured schema with a result array.
- **Spend a spawn only where isolation buys something:** a separate worktree, an
  independent perspective (adversarial verify, judging), or context that one
  agent could not hold.
- **Estimate before launching.** State `spawns × baseline + expected work` for
  any fan-out above ten agents, and shrink the fan-out if the baseline
  dominates.

## Probe the route before a fan-out

A model alias resolves through the host's environment, and that environment can
be stale. On 2026-11-05 a long-lived host daemon still carried a retired
provider's alias map, so every cheap-tier alias resolved to a model that no
longer existed, and a 53-agent fan-out failed in its first second.

- **Before any fan-out above ten agents, spawn one minimal probe per distinct
  model it will use.** Launch the fan-out only when every probe answers.
- **A failed probe stops the run.** Do not fall back silently to the inherited
  model. That trades a loud failure for the most expensive allocation available.
- **If an alias misroutes, resolve the class to the host's current id at spawn
  time**, for example from the host's own model list, and record the id in the
  run log. Never copy an id from a document; the ban in [Tier map](#tier-map)
  still holds.

## Budget interaction

Allocation happens **within** the existing run budgets, never around them. It
changes what each task costs, not how many tasks there are:

- `concurrency`, `fix_budget`, `review_budget`, and the review scope budgets are
  unchanged by any allocation decision.
- Allocating a cheaper tier does not license spawning more lanes than
  `concurrency`, and allocating a top tier does not license exceeding
  `review_budget` to double-check it.
- If the right allocation does not fit the budget, that is a scoping problem to
  surface to the operator, not a budget to quietly widen.

## Host-native orchestration delegation

**Directive of 2026-08-19.** When a multi-task run executes on a host that has a
native multi-agent orchestration primitive, **trigger that primitive rather than
reimplementing fan-out**. Ultragoal's own worktree fan-out is the portable
fallback, not the preferred path on a host that already ships one.

Two conventions govern the table below, both inherited from the host capability
matrix: **never emulate an unsupported host primitive**, and **name the path
actually taken** rather than letting the fallback pass as the native one.

| Host        | Native orchestration primitive                                            | What to do today                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code | ultracode / Workflow tool (`agent()`, `parallel()`, `pipeline()` scripts) | Use it when the run prompt carries the `ultracode` opt-in keyword. Every `agent()` call passes `model` and `effort` in its options                |
| Codex       | none documented                                                           | Ultragoal worktree fan-out, driving `codex exec` per attempt                                                                                      |
| OpenCode    | none documented                                                           | Ultragoal worktree fan-out, driving `opencode run` per attempt                                                                                    |
| Antigravity | Subagent system (`invoke_subagent`, `define_subagent`)                    | Native subagent orchestration in interactive sessions; headless `wp ultragoal` worker adapter tracked in `antigravity-headless-review-and-worker` |
| Cursor      | none documented                                                           | Ultragoal worktree fan-out                                                                                                                        |

ultracode: read `wp review quota --json` once before launching the Workflow script and leave `limited` providers out of each `agent()` model choice (`parallel-orchestration-quota.md` § Quota awareness across hosts).

"Not documented" is a claim about this repo, not about the host. The capability
matrix (`src/cli/commands/init/scaffolders/agent-hooks/capability-matrix.ts`) is
hook-event-scoped and enumerates no orchestration primitives.

The Claude Code Workflow surface was verified on 2026-11-05. Each `agent()` call
accepts `model` and `effort` options. When they are omitted, the agent inherits
the orchestrator's model and effort, which breaks the
[iron law](#iron-law-every-spawn-names-its-model-and-its-effort). Set them on
every call, and cut a stage's agent count with the
[spawn tax](#spawn-tax-fan-out-width-is-a-cost-of-its-own) in mind.

Do not synthesize a delegation call against a primitive whose invocation grammar
has not been verified. An invented call fails opaquely and reads as an executor
defect rather than a missing capability.

When a primitive is confirmed, register it in a per-host primitive surface and
link it from here. Do not grow a second copy of this table inside a skill.

## Why this rule exists

Every parallel run makes this decision, and before this rule the only place it
was written down was a tier table inside `parallel-orchestration-quota.md` that
the three skills which actually spawn executors — `ultragoal`, `autopilot`, and
`team` — did not reference. An agent following those skills had no pointer to
it, so the default held: one flat model and one flat effort, applied to scouts
and protocol changes alike.

## Known gap

Model and effort allocation is **prose-level policy only**. The ultragoal CLI
surface (`wp ultragoal new`, `wp ultragoal run`) accepts no `model`, `effort`, or
`tier` field, so nothing validates that a dispatch honoured this rule. Adding
that field is a genuine follow-up touching `src/mcp/tools/` and
`src/ultragoal/*`, not a documentation change.

The Claude Workflow PreToolUse guard (`docs/hooks-workflow-results.md`) already
inspects inline scripts. It does not yet flag an `agent()` call that omits
`model` or `effort`, or a per-item fan-out wide enough for the spawn tax to
dominate. That check is a code follow-up with its own blueprint.
