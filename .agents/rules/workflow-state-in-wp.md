---
description: Workflow state lives in wp's store, not in committed files
trigger: model_decision
---
# Workflow state lives in wp's store, not in committed files

Workflow state, evidence, measurements and handoffs are product data. They go
into wp's store (the local SQLite authority, synced to the Webpresso platform)
through wp verbs, and never into new committed `.json`/`.jsonl`/`.txt`/`.md`
files. Git holds code, tests, fixtures and human-reviewed policy.

- **Task proof** (logs, command output, JSON dumps): keep raw output outside
  the repo, for example under `~/.cache/<lane>/`. Write an Evidence Contract
  JSON array there that summarizes each check (`kind`, `result`, `ts`,
  `command`, `exit_code`), and record it with
  `wp blueprint task verify <slug> <taskId> --evidence-file <absolute-path>`
  (MCP `blueprint_task_verify`). The verb parses only that array, not raw
  logs. Cite long output by CI run or artifact URL.
- **Handoff or research notes**: fold the load-bearing facts into the owning
  blueprint (MCP `blueprint_save`). Raw dumps stay outside the repo.
- **New tech-debt items**: wait for the store-backed `wp tech-debt`. Until it
  ships, record a blueprint task or a draft blueprint.
- **CI timings, baselines, benchmark output**: CI publishes a workflow
  artifact. Cite the run; do not commit a snapshot.
- **Review outcomes**: `wp review gate` only.
- **Evidence for reviewers**: put it in the PR body or check output.

Exceptions, until each kind migrates:

- Blueprint overviews, review-gate ledgers and artifacts, and errata stay,
  because wp verbs still write them.
- You may edit existing state files; adding a new one is the refusal.
- A human-decided value that a reviewer approves (an allowlist, a ratchet, a
  config) is policy and stays in Git. A value a tool measures, or a workflow
  verb writes, is store data.

`wp audit committed-state-paths` enforces this rule. It refuses added state
files and names the verb to use, and its vocabulary is the one list of state
roots; do not restate that list elsewhere. The rule and the audit are retired
at the offline-first-product-coordinator hard cut (Task 7.1).

Prior art: Ink & Switch, "Local-first software" (Onward! 2019); Terraform
remote-state guidance (state never in VCS).
