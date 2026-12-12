---
description: Guard redirects must be followable — truthful MCP routing
trigger: model_decision
---
# MCP redirect truthful routing

A pretool-guard denial is a routing instruction, not a wall: it may only
redirect to a surface that can complete the task:

- **(a) an MCP tool proven to serve the target repo.** The worktree manager
  resolves the target repository from the request `cwd` exactly as `rebind` does;
  a cwd resolving to no registered repository **refuses, naming the cwd**, and
  anchor-repo fallback is forbidden silent cross-repo mixing.
- **(b) a CLI verb proven to parse.** Every CLI fallback hint a guard names is an
  exported constant in `src/hooks/pretool-guard/hint-registry.ts`, and
  `hint-registry.test.ts` enforces: every hint's match prefix resolves to a
  **complete, uniquely identifying verb path** (interpolating an argument stays
  legal, a verb does not); a registry-closure scan fails on any CLI-shaped
  literal not imported from the registry; and `mcp-sentinel.ts` states that
  liveness proves neither caller capability nor per-repo serviceability, naming
  `WP_MCP_UNAVAILABLE` as the sanctioned recovery.

A write whose target resolves to a primary-like checkout **refuses** by name,
naming `wp worktree rebind <slug>` as the recovery (`GUARD_PRIMARY_CHECKOUT_WRITE`).

## The escape, exactly

`WP_MCP_UNAVAILABLE=1` converts a deny into an allow ONLY for one simple
command whose normalized argv starts with the denying hint's complete-verb-path
match prefix. Trailing arguments and flags are fine; the raw denied command stays
denied. **A leading directory change is part of that one command** — every Bash
call starts in the host's repo, so a bare escape addresses only it. Accepted:

```bash
cd <dir> && WP_MCP_UNAVAILABLE=1 <fallback>     # also cd a && cd b, pushd
env -C <dir> WP_MCP_UNAVAILABLE=1 <fallback>    # -C<dir>, --chdir=<dir>, either order
```

Denied, exactly: `WP_MCP_UNAVAILABLE=1 cd <dir> && <fallback>` (that sets the var
for `cd`, not the tail); any other `env` flag (`-i`, `-u`, `-S`); a segment after
the tail; a trailing `&`; a subshell; `;`, `||`, `|`; a non-`cd` leading segment;
substitution; redirection. The denial prints these shapes, so message and rule are one.
**Two channels, literal `1`:** the command-string env prefix and the hook process
env; any other value is unset. **Per-validator:** an escape softens only the
validator that names it (`WORKTREE_DISCIPLINE_SKIP=1`, one invocation, never
persists). **Advisory accounting:** session-keyed JSON, atomic write, 14-day
prune; missing or corrupt state changes no verdict, only the warning.

## Session and quality tools trust a registered checkout

`session_*` and quality tools (`test`, `lint`, `typecheck`, `audit`) accept a cwd
in any checkout the registry knows, judged by `resolveTrustedSessionProject` after
`realpath` on a separator boundary (so `<repo>-evil` is refused). Foreign or stale
live MCP code refuses with `DELEGATION_WITHHELD` plus checkout-local recovery; nothing
is spawned.

## Dispatch to a subagent that HAS the tools

`implementer`, `explorer`, `code-reviewer` and `doc-writer` carry no wp MCP tools;
the host's general agent (AGENTS.md agent mapping) does. Dispatch wp MCP work
there with an explicit model and the cwd.

## Custody refusals name the acting lane

The IN-PLACE refusal names the holder, the lane the command **acts as**, and that
the gated directory is the holder's worktree; a plain collision keeps the
release/transfer text unchanged. "Run it from inside that worktree" is truthful
only for an **unbound** invoker — a **lane-bound** one is never sent into another
lane's worktree. Release, `wp ownership list` prune and transfer cover collisions.

On 2026-08-19 five lanes of a 13-lane run dead-ended on one defect: redirects to
MCP tools the caller could not invoke, naming fallbacks that did not parse.
