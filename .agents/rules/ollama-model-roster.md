---
trigger: glob
globs: >-
  catalog/agent/rules/ollama-model-roster.md,packages/scripts/refresh-ollama-model-roster.ts,packages/scripts/check-ollama-model-roster-drift.ts
---
# Ollama cloud model roster and situation routing

When a session runs on an ollama-backed box, resolving an allocation class to a
concrete model id happens through **this document only**. The roster below is a
dated snapshot of live registry ids with probe-derived stats; ids rot (both
`kimi-k2.5:cloud` and `qwen3-coder-next:cloud` were configured locally and dead
in the registry on 2026-09-16), so never copy an id from anywhere else — old
briefs, plans, transcripts, or session notes included.

## The sanctioned id-resolution exception

`model-effort-allocation.md` bans hardcoded model ids in briefs, plans, rules,
and skills, and this document is the **one named exception**: it is the dated,
script-refreshed id-resolution surface that class-based allocation points at.
Allocation itself stays class-based; only the class→id lookup lives here.

## Roster

<!-- ollama-model-roster:begin -->

Ownership of this marked block is split by line class. The refresh script
(`wp run ollama:refresh-model-roster`) owns and rewrites ONLY the Params,
Context, and Capabilities columns of this table, the alias snapshot below, and
the `roster_fetched` frontmatter date — all probe- or config-derived. The Model
id, Use for, and Tier class columns, and row membership itself, are hand-owned:
an agent or human edits them in place without confirmation (swap a dead id's
row, add a vetted candidate), then reruns the refresh. The drift check
(`wp run ollama:check-model-roster-drift`) is what keeps the two halves
consistent.

| Model id                  | Use for                                                                  | Tier class                          | Params  | Context | Capabilities                        |
| ------------------------- | ------------------------------------------------------------------------ | ----------------------------------- | ------- | ------- | ----------------------------------- |
| kimi-k3:cloud             | Flagship orchestration and long-horizon agentic work                     | opus-class orchestration            | 2.81T   | 1M      | completion, thinking, tools, vision |
| kimi-k2.7-code:cloud      | Code-specialist implementation lanes                                     | sonnet-class code specialist        | 1.04T   | 256K    | completion, thinking, tools, vision |
| glm-5.3:cloud             | Frontier-class general reasoning and writing; close-to-flagship fallback | opus-class frontier general         | 753B    | 1M      | completion, thinking, tools         |
| glm-5.3-flash:cloud       | Fast scouting, grep-and-report, and status work                          | haiku-class scouting                | 321B    | 1M      | completion, thinking, tools, vision |
| deepseek-v4-pro:cloud     | Deep-reasoning plan and review passes that need no vision                | opus-class judgment (text-only)     | 1.65T   | 1M      | completion, thinking, tools         |
| deepseek-v4.1-flash:cloud | Fast bulk generation with a large output budget                          | haiku-class bulk generation         | 763B    | 1M      | completion, thinking, tools, vision |
| minimax-m3:cloud          | Long-document or image-bearing analysis                                  | sonnet-class multimodal analysis    | unknown | 500K    | completion, thinking, tools, vision |
| qwen3.5:cloud             | Low-cost general implementation                                          | sonnet-class general implementation | 397B    | 256K    | completion, thinking, tools, vision |

### Alias snapshot

Written by the refresh script from the live `~/.ollama/config.json` and
`~/.ollama/server.json`; do not hand-edit.

<!-- ollama-model-aliases:begin -->

**From `~/.ollama/config.json` integrations:**

- `claude` models: `deepseek-v4.1-flash:cloud`
- `claude` aliases: `fast` → `glm-5.3-flash:cloud`, `primary` → `kimi-k3:cloud`
- `opencode` models: `kimi-k2.7-code:cloud`, `qwen3.5:cloud`

**From `~/.ollama/server.json` prefix aliases:**

- `claude-haiku-*` → `glm-5.3-flash:cloud`
- `claude-sonnet-*` → `qwen3.5:cloud`

<!-- ollama-model-aliases:end -->
<!-- ollama-model-roster:end -->

## Ops playbook

- **Before relying on an id, verify it locally:** `ollama list` shows pulled
  models and `ollama show <id>` confirms a registry id resolves. A configured
  alias pointing at a dead id fails at spawn time, not at config time.
- **Refresh:** `wp run ollama:refresh-model-roster` (ollama-backed box only)
  re-probes every roster id, rewrites the script-owned cells, re-derives the
  alias snapshot from the live config files, and stamps `roster_fetched`. A
  second consecutive run is byte-identical.
- **Dead id handling:** edit the row out of the table yourself — membership is
  a sanctioned hand change, no confirmation needed — then rerun the refresh so
  the drift gate goes green. Never leave a dead id in place "temporarily"; the
  drift check fails on it, which is the point.
- **Alias ownership:** `~/.ollama/config.json` `integrations.<host>.models` and
  `.aliases` (fast/primary) plus the `~/.ollama/server.json`
  `claude-haiku-`/`claude-sonnet-` prefix aliases decide what configured hosts
  resolve to. These belong to the operator: a human changes them in the config
  files, not here, and the snapshot follows. An agent reports a mismatch instead
  of editing routing config, and reports the id the route actually served rather
  than assuming the requested alias resolved.
- **New candidates:** at refresh time, compare the roster against the public
  cloud catalog (<https://ollama.com/search?c=cloud>) and add a vetted row by
  hand. Registry enumeration is deliberately manual, not scripted — a scripted
  catalog scrape is a brittle dependency this rule does not take.
- **Drift check:** `wp run ollama:check-model-roster-drift` fails when
  `roster_fetched` is older than `staleness_threshold_days`, when a roster id
  no longer resolves in the registry, or when the alias snapshot diverges from
  the live config files. On a box without ollama only the registry probe
  skips — staleness still fails everywhere, so refresh before the threshold.
