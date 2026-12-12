---
description: Global hooks must be bounded and lifecycle-owned
trigger: model_decision
---
# Hook Hot Path

- `WP_HOOK_SPECS` alone owns global managed hooks. Skill frontmatter may describe
  host-native components; never project it into global Claude/Codex settings.
- Keep matchers narrow and synchronous work bounded. No audits, test runners,
  installs, network calls, or full-repo discovery on the turn path.
- Pre-push runs with remote transport open: check a stable receipt there.
  Run long local checks before push; never hold transport idle for tests/audits.
- Preserve unrelated hooks/report sources. Setup may remove tagged projections and retired aliases, never untagged commands.
- Prove effective sources, stable IDs and contract state with migration fixtures,
  `wp audit hook-surface`, and `wp hooks doctor/status`.
- Timeouts are host deadlines. Profile and repair the owning source; never raise
  timeouts or move policy hooks to async to mask slow work.
- Guard redirects must use MCP tools serving the target repo or CLI verbs that
  parse, honoring documented escape envs. See [routing](./mcp-redirect-truthful-routing.md).
- Workflow inspection is bounded and inline-only: only complete proof of nullable-result loss denies. Unsupported/opaque flows stay native-owned; analyzer/child faults warn. undefined-safety requires `== null` throw or optional status records. See [Workflow result handling](../../../docs/hooks-workflow-results.md).
