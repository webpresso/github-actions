---
description: Agent scratch never becomes repo dirt
trigger: model_decision
---
# Agent scratch never becomes repo dirt

Agent command dumps that land in a working tree show up as untracked files and
wedge the gates that require a clean tree — `wp worktree merge-cleanup` refuses,
and `wp ci-preflight` reports dirty paths. Prevention happens at write time.

## The rule

> **A write that creates a new file directly at the repo root is refused,
> whatever it is named.**

Keyed on location, not on a name prefix. The predecessor rule named one prefix,
`.tmp-*`, and could not name what an agent would invent next: `.pr1267-*` dumps
and a `tmp-parse-ledger-main.ts` residual both walked past it.

| Write                   | Verdict | Why                             |
| ----------------------- | ------- | ------------------------------- |
| `.pr1267-status.json`   | refused | new file at the repo root       |
| `tmp-ledger.ts`         | refused | new root file (no dot needed)   |
| `src/deep/new-file.ts`  | allowed | below the root                  |
| `.gitignore` (edit)     | allowed | already exists                  |
| `package.json.tmp-4242` | allowed | sibling suffix, not a root file |

The repo root is anchored on `pnpm-workspace.yaml` (`findRepoRootFrom`), chosen
over a `git` subprocess because this runs on every Write/Edit. Outside any
workspace the rule degrades to allow.

**Root subdirectories are intentionally out of scope.** A dump under a new root
directory (`.pr1267/status.json`) is not refused by the location rule. That is a
deliberate scoping decision, pinned by
`agent-scratch-hygiene.test.ts` → "allows new files below the repo root".

## Both write legs, one rule

The Write/Edit guard and the shell redirect/`tee` guard call the same
`isForbiddenNewRepoRootFile`. The shell leg extracts its targets with a
quote-aware lexer (`redirect-targets.ts`), not text matching, because a regex
cannot separate a redirect from prose:

- `2>&1`, `>&2`, `1>file` — descriptor forms, no file target invented
- `git commit -m "a > b"` — a `>` inside a quoted argument is not a redirect
- `>file` (no space), quoted targets with spaces, `&>` — all resolved
- `$OUT`, `$(mktemp)` — unresolvable, so the leg **fails open**

When the command changes directory, the target is resolved through the proven
success-gated cwd chain (`resolveEffectiveCwd`), so `cd <dir> && … > dump.json`
is judged where the redirect actually runs. An ambiguous chain fails open. This
is a routing nudge, not a security boundary.

## Write scratch to a sanctioned sink

- `$TMPDIR/webpresso/scratch/` — outside every worktree.
- `.webpresso/agent-scratch/` — in-repo, already gitignored.

Or skip the file entirely and use the `session_*` tools, which index large
command output without touching the tree.

Creating a genuinely new root file is rare and deliberate, so it takes an
explicit opt-out: `WP_ROOT_FILE_SKIP=1`.

## Prevention is generalized; tolerance is frozen

Two surfaces look symmetric and are not:

| Surface        | Question                            | Failure direction       |
| -------------- | ----------------------------------- | ----------------------- |
| **Prevention** | may this write happen?              | fails closed → friction |
| **Tolerance**  | may this untracked file be ignored? | fails open → data loss  |

`isIgnorableAgentScratchPath` (`src/worktrees/owner-dirt.ts`) decides which
untracked paths the dirt gates skip. Its list stays exactly as it is. Widening it
would make `merge-cleanup` and `ci-preflight` silently ignore files a user
actually wrote — trading a friction bug for a data-loss one.

If prevention holds, tolerance never needs to grow, because the dumps never land.
**Do not "fix the inconsistency" by widening the tolerance list**, and do not add
dump globs to `.gitignore` for the same reason: ignoring a file hides it from the
operator instead of preventing it.

## Related

- `catalog/agent/rules/hook-hot-path.md` — why the anchor is a stat walk and
  never a `git` subprocess.
- `catalog/agent/rules/evidence-discipline.md` — why extraction is a lexer
  rather than a regex that is usually right.
