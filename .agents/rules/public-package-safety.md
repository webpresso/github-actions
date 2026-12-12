---
trigger: glob
globs: package.json,.npmignore,.npmrc,README.md,docs/**,catalog/**
---
# Public Package Safety

Treat every publishable package tarball as public, even when today's registry
or `publishConfig.access` is restricted. A package release is a disclosure
boundary: only intentional API, documentation, and assets belong inside it.

## Keep out by default

- secrets, credentials, private keys, tokens, and token-shaped fixtures;
- absolute local paths such as `<absolute-local-path>` or machine-specific
  cache paths;
- private repo names, customer/workspace examples, and internal package aliases
  such as `<workspace-alias>/*` unless they are deliberately public examples;
- strategy notes, research docs, founder/market context, private roadmaps, and
  unpublished architecture rationale;
- raw `src/`, tests, fixtures, snapshots, generated IDE/agent surfaces, and
  sourcemaps with embedded source unless the package is intentionally
  open-sourcing that material;
- helper binaries, subpath exports, or files that are not meant to be durable
  public API.

## Required release gate

Before any package is made public, or before changing `files`, `bin`, `exports`,
publish workflow, registry, or catalog assets:

1. Run a dry tarball inspection with the repo's package manager facade or
   `npm pack --dry-run --json`.
2. Review the resulting file list as the source of truth for what will ship.
3. Run the package-surface/secret guardrail available in the repo.
4. Confirm public `bin`, `exports`, and `files` are intentional API.
5. Remove or quarantine denied content before publishing.

If the tarball includes a denied class of content, the package is not ready to
publish. Fix the package surface instead of documenting the leak as acceptable.

## Shared deploy-contract surfaces stay provider-neutral

If a public package or template documents the approved Durable Object preview
lanes contract, keep the shared surface policy-only:

- treat `dev`, `preview_main`, `preview_pr_<n>`, and `prd` as internal lane
  IDs, not as Cloudflare-facing environment names;
- derive provider env names separately and make them dash-safe;
- document that Durable Object-backed previews must not depend on Preview
  URLs; the default is custom-domain environment previews, with
  `workers_dev_env` reserved for explicit exception cases;
- keep the production release metadata path aligned with
  `deploy.cloudflare.production.metadataPath` in the repo config;
- require the consuming repo's workflow/verifier to fail closed for
  migration-bearing Durable Object releases;
- keep provider-specific plumbing, secrets, bindings, and release mechanics
  out of shared Webpresso app code, docs, and examples.

Shared packages may define the contract and the guardrail names
(`verify:deploy-contract`, metadata path, internal lane IDs), but the
provider-specific implementation belongs in the consuming repo that owns the
deployment target.
