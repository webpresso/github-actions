---
trigger: glob
globs: >-
  src/tool-runtime/**,src/cli/commands/init/scaffolders/**,THIRD-PARTY-NOTICES*.md
---
# Managed third-party tool binaries

Policy for when the app **embeds** an upstream CLI inside the compiled `wp`
versus leaving install to the host package manager / user.

## Decision rule (YAGNI)

Manage a binary only when **all** of the following hold:

1. **Invisible filter or sidecar** — used on agent/hook hot paths without the
   user intentionally invoking it (e.g. output filtering).
2. **Freestanding install creates dual ownership** — PATH/`init` hooks or
   second install stories fight path-stable `wp` surfaces.
3. **Small, pinned, capability-probed** — single static binary (or tiny
   archive), Apache/MIT-class license, bounded probe, fail-open degrade.
4. **No existing first-class package channel** — if the tool is already the
   workspace package manager or a full runtime (npm/vp/bun), do not invent a
   parallel download channel.

Otherwise: **probe + install hint**, or rely on existing global/package install.

## Analyzer lane

An intentionally invoked analyzer is a second lane beside the invisible-filter
rule above. It may deviate from the invisible-filter criteria only when **all**
of the following hold:

1. **User-invoked through a documented `wp` verb**, not a transparent filter.
2. **Pinned single executable per supported target**, embedded with a verified
   digest through the existing tool-runtime path.
3. **No PATH, environment or runtime-download fallback.**
4. **License** is either permissive or a recorded, specifically qualified
   exception carrying notices and a Corresponding Source mechanism.
5. **Fail-closed**, so any payload, initialization or execution failure yields
   `incomplete` and never a silent disable.
6. **Bounded to selected inputs** with bounded output, wall deadline and owned
   process-tree termination.

## Inventory (current)

| Tool                         | Lane                                                                | Why                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **shell-output filter**      | **Embedded** (`src/tool-runtime/`)                                  | Transparent pretool-guard filter only; **agents never invoke it by name**; freestanding third-party PreToolUse hooks retired; verified bytes embedded in each compiled `wp`                                                                                                                                                |
| **wp**                       | First-party                                                         | Own product binary / runtime staging                                                                                                                                                                                                                                                                                       |
| **vp** (vite-plus)           | **Host / package-manager**                                          | Workspace package manager + global `vp install`; CI uses `voidzero-dev/setup-vp`; `resolveGlobalCapableVpCommand` — not a cache-download sidecar                                                                                                                                                                           |
| **bun**                      | **Host runtime**                                                    | JS runtime; the toolchain vocabulary's owner-official installers are the install route (bun.sh script on darwin/linux, bun.sh/install.ps1 on win32); often co-installed with vite-plus; do not dual-manage                                                                                                                 |
| **actionlint**               | **Analyzer** (declared, not embedded yet); host copy **probe-only** | Workflow YAML semantics with the ShellCheck and Pyflakes integrations explicitly disabled; invoked through `wp analyze workflows`. A contributor's host copy is only probed: the `wp setup` toolchain summary, the `wp doctor` toolchain row, and `runtime-check` print its install hint; not on agent PreToolUse hot path |
| **shellcheck**               | **Analyzer (conditional)** (declared, not embedded yet)             | GPL-3.0; invoked through `wp analyze shell` with `--norc` and without `-x`; conditionally shipped per target, and only with the Corresponding Source mechanism `THIRD-PARTY-NOTICES.md` describes                                                                                                                          |
| **tgrep**                    | **Analyzer** (declared, not embedded yet)                           | MIT; live text search through `wp analyze search`, always with `--no-index`: it never builds, persists or reads an index                                                                                                                                                                                                   |
| **playwright** / MCP plugins | **Opt-in package**                                                  | Explicit setup/MCP install; not silent binary cache                                                                                                                                                                                                                                                                        |

## Hard rules

- Do **not** add managed downloaders for `vp` or `bun` without a product
  decision that retires the package-manager install path (would fork ownership).
- Do **not** reimplement upstream filter/CLI logic in TypeScript to avoid
  shipping a binary.
- An embedded tool's version and per-target archive/native digests live in one
  typed asset manifest under `src/tool-runtime/`, not in
  `compatible-versions.json`. Only the explicit filter-asset build step and
  release steps download; no consumer command downloads, and there is no setup install step.
- The runtime resolves only the verified embedded bytes, materialized into a
  digest-addressed cache and re-checked before use. There is no environment
  path override, kill switch, or PATH fallback; an unavailable filter reports
  its reason and the command runs unfiltered.
- Document the license in `THIRD-PARTY-NOTICES.md` (plus generated crate
  notices for statically linked binaries) and pack both files.
- Freestanding third-party PreToolUse hooks remain forbidden; setup strips
  known legacy freestanding filter-hook markers. Agents never invoke the filter
  CLI by name.

## Host tool surface (pretool redirects)

When the host lacks Webpresso MCP (a host without a connected MCP server),
set `WP_HOOK_TOOL_SURFACE=cli` (or `bare`) so pretool deny/sandbox wire text
leads with public `wp …` / offline forms instead of MCP-only dead ends.
Default remains `mcp` for hosts that register Webpresso tools.

## Per-surface config paths

CLI and desktop-app settings differ per host where code models both surfaces.
Only the pairs below are modeled in code.

- **Codex** — CLI config at `~/.codex/config.toml` (home overridable via
  `CODEX_HOME`) vs desktop app-server trust through the `createCodexAppServer`
  seam (`src/cli/commands/init/scaffolders/agent-hooks/index.ts`) — no further divergence modeled in code.
- **Claude** — CLI settings at `~/.claude/settings.json` vs plugin-owned hooks
  at `packages/plugin-claude/hooks/hooks.json` (tagged `wp-*` settings entries are leftover) — no further divergence modeled in code.
- **OpenCode** — CLI config at `~/.config/opencode` under the native npm
  plugin lifecycle (`packages/plugin-opencode`) with per-spawn auth isolation via `XDG_DATA_HOME` (per-account `auth.json`, not the global credential store) — no further divergence modeled in code.
- **Antigravity** — CLI and desktop plugin config at `~/.gemini/config/` (`mcp_config.json`, `hooks.json`, `plugins/wp/`), user credentials preserved with `0600` permissions in `~/.gemini/config/config.json`, workspace settings at `.gemini/config.json` and `.antigravity/settings.json`, and session memory/usage extracted from `brain/*/transcript.jsonl` — no further divergence modeled in code.

## Implementation pattern (when embedding a tool)

1. One pure typed manifest (version, archive, member, digests, sizes per target).
2. One build-only acquirer that verifies digests before writing a payload.
3. One runtime resolver under `src/tool-runtime/`; all call sites import it (DRY).
4. Tests use a synthetic payload and manifest through a test-only helper; no
   network in unit tests.
