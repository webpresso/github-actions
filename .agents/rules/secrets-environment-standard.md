---
trigger: glob
globs: .webpresso/secrets.config.json,src/secrets/**
---
# Secrets Environment Standard

A repository that deploys with `wp` names its Doppler configs the same way
every time. This rule defines those names and the one safety invariant around
changing them. It does not describe how to move a repository between configs.

| wp lane                                          | wp profile           | Doppler config                                                               | Default CI secret                     |
| ------------------------------------------------ | -------------------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| `preview_main`, every numbered `preview_pr` lane | `preview`            | `preview` or a site's `preview_` branch; one per site for all PRs            | `CI_SECRET_PROVIDER_TOKEN_PREVIEW`    |
| `prd`                                            | `production`         | `prd` or a site's `prd_` branch                                              | `CI_SECRET_PROVIDER_TOKEN_PRODUCTION` |
| local (`wp secrets run`)                         | `preview` by default | as above; a repository that does not deploy may use `dev` or a `dev_` branch | none (personal login)                 |

1. A deploying Doppler project uses the environments `dev`, `preview` and
   `prd`, with no staging environment. A new project's default `stg` is
   replaced by `preview` before any token is minted for it. All PR previews of
   a site share one preview config, and a deploying repository maps its
   `preview` profile to `preview` or a `preview_` branch.
2. A Doppler project is the boundary between anything whose secrets must not
   mix. Sites under one owner may share a project through branch configs only
   when their secrets need no separate boundary. Anything whose secrets must
   stay separate gets its own project, whoever owns it.
3. Never rename or delete a Doppler config that a committed secrets config or
   a live token still names. Moving a repository to a standard config is a
   separately planned and reviewed cutover; this rule does not prescribe it.
4. `wp audit secrets-config` and `wp secrets doctor` check names in local
   metadata only. A warning is guidance, not a failure. The check also accepts
   `dev` and `dev_` names for the `preview` profile, because it cannot tell
   whether a repository deploys; those names are for repositories that do not.
5. Agents never ask the user to mint, retrieve, paste, or install a credential
   — including an automation/2FA-bypass token or a one-time password — so the
   agent can perform a privileged write. See `agent-guide.md` § Never ask the
   user to mint or hand over a credential.
