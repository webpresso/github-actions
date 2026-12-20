---
type: research
last_updated: "2026-12-20"
---

# Reusable workflows on GitHub and Forgejo 17

[GitHub OIDC](https://docs.github.com/en/actions/reference/security/oidc)
requires `id-token: write`. GitHub rejects Forgejo's `enable-openid-connect`
key. The [Forgejo workflow reference](https://forgejo.org/docs/latest/user/actions/reference/)
describes caller secret mappings. On 17.0.4, discovery rejected the GitHub
`on.workflow_call.secrets` declaration before any job started. Only optional
declarations can be removed safely here. The caller still has to map each
secret explicitly.

## Expansion experiment, 2026-12-20

Forgejo [17.0.4](https://codeberg.org/forgejo/forgejo/src/tag/v17.0.4/go.mod)
uses [runner v13.3.0](https://code.forgejo.org/forgejo/runner/src/tag/v13.3.0/act/jobparser/jobparser.go).
Following the [server's parser options](https://codeberg.org/forgejo/forgejo/src/tag/v17.0.4/services/actions/workflows.go),
call `jobparser.Parse` with `EnableNamespaces` and `ExpandInstanceReusableWorkflows`.
Supply a caller with the required inputs, one explicit secret mapping and a
fetcher returning the candidate YAML. Inspect `SingleWorkflow.EnableOpenIDConnect`
on the expanded jobs. With two dummy secrets, `EvaluateWorkflowCallSecrets`
returned only the explicitly mapped value.

| Candidate             | Caller | Preview, production, release | Security, scan |
| --------------------- | ------ | ---------------------------- | -------------- |
| Callee job grant      | off    | off                          | both off       |
| Callee workflow grant | off    | on                           | both on        |

`expandReusableWorkflow` re-reads the serialized inner job. The intermediate
job loses its job-level flag, but the original workflow-level flag survives.
Generate only single-job callees. Re-run the experiment before changing
the host policy on a runner upgrade. Parser expansion verifies the grant
and secret mapping; token issuance and Platform trust require a live canary.
