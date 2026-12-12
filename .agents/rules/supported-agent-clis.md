---
trigger: always_on
---
# Supported Agent CLIs (Tier 1)

webpresso ships building blocks for AI coding-agent CLIs. We
support a fixed set of CLIs at a single tier. Plans, benchmarks, docs, and
plugins MUST honor this tier list. Do not add a CLI without tier classification.

## Tier 1 — must work perfectly (P0)

| CLI                             | Provider model                                           | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude Code** (`claude`)      | Anthropic                                                | webpresso's native plugin runtime; primary reference consumer uses it; transcript-window aggregate token totals (precision: "aggregate", costEligible: false)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Codex CLI** (`codex`)         | OpenAI (configurable)                                    | Already integrated via `/codex` skill for second-opinion review; widely used by webpresso engineers; cumulative session token counter (precision: "cumulative", costEligible: false)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **OpenCode** (`opencode`)       | Provider-agnostic (Anthropic, OpenAI, OpenCode Go, etc.) | v2 `opencode.db` (`session_v2` token/cost telemetry + multi-provider `credential` store); Session-level token totals only (`-f json` + `opencode stats`); cache isolation depends on dispatched provider                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Antigravity** (`antigravity`) | Google DeepMind (Gemini, Claude, GPT-OSS)                | Native plugin surface (`~/.gemini/config/plugins/wp/`, `packages/plugin-antigravity`) across Antigravity 2.0 App, IDE, and system-installed `agy` CLI (`wp antigravity`); multi-provider model catalog (`agy models`: Gemini, Claude, GPT-OSS); turn-level context (`context_tokens` from latest turn) + cumulative session token extraction from `brain/<id>/.system_generated/logs/transcript.jsonl` (`precision: "aggregate"`, `costEligible: false`); read-only ambient login posture; hooks + `mcp_config.json`; headless `wp review gate` and `wp ultragoal` worker execution supported via `agy` (`-p --output-format stream-json --sandbox --disable-slash-commands`), dynamic `agy models` enumeration, and kernel-isolated repository containment |

Tier 1 requirements (CLI-agnostic; per-row metering differences are documented
in the table above, not as a separate tier):

- Token-usage capture (transcript-window or session-level aggregate totals where the CLI exposes them;
  session-level totals at minimum)
- Plugin/extension surface with isolatable scope (`--plugin-dir`, etc.)
- Reproducible session lifecycle (`--no-session-persistence` or equivalent)
- Tested in CI for every relevant webpresso release

## Hard rules

- **Plans MUST classify each CLI they reference by tier.** A plan that says
  "supports Claude, Codex, and Aider" without a tier table is incomplete.
- **Benchmark reports MUST label every cell with the CLI.** Cells using a CLI
  with documented metering degradations (see the OpenCode or Antigravity rows) show
  granularity disclaimers; degraded numbers are NOT directly comparable to
  per-call numbers without explicit caveat.
- **Docs MUST refer back to this rule** rather than re-listing CLIs. If a doc
  says "supported CLIs", it links here. Single source of truth.
- **Adding a new tier-1 CLI requires** plan-eng-review approval + integration
  test coverage + usage extractor.
- **Removing a tier-1 CLI** requires CEO-review-level scope decision (it's a
  product position change).

## Non-goals

- Universal agent-CLI abstraction. We pick a fixed set of winners.
- Wrapping vendor SDKs. We integrate via CLI subprocess only — keeps our code
  vendor-agnostic and dependency-free. That non-goal governs **product
  CLI support**. It does not reach an Ultragoal-only execution backend such as
  the `remote-session` host (`src/ultragoal/execution/remote-session-host-adapter.ts`),
  which is the same class as the existing generic `process` host and is never a
  default-on product CLI.

## See also

- `package-conventions.md` for which packages may import which CLI
- `workflow-skills-routing.md` for how workflow and browser skills route
- `docs/research/2026-11-17-context-footprint-measurement-all-hosts.md` for
  the per-host benchmark method (`wp bench context-footprint`) that runs
  every CLI in this matrix, with each host's version, flags and outcome
