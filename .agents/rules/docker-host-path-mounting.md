---
trigger: always_on
---
# Never bind-mount managed host paths into local Docker containers

Never bind-mount a managed worktree, the primary checkout, or any path you
must later delete into a container served by **Docker Desktop on macOS**.
Stage a copy instead. Evidence and citations live in
[`docs/research/2026-11-01-docker-virtiofs-worktree-holds.md`](../../../docs/research/2026-11-01-docker-virtiofs-worktree-holds.md)
(the SSOT for this rule): Docker Desktop's macOS file sharing (VirtioFS) makes
the Apple Virtualization.framework VM process hold **read file descriptors on
every host file the guest touched**, and those descriptors are not released
when the container is removed — they persist until the Docker VM restarts,
invisible to `docker ps`. One stale descriptor is enough to make
`wp worktree remove` / `merge-cleanup` (correctly) refuse cleanup of a
fully-merged worktree.

## Do this instead

1. **Copy-stage.** `docker create` the container, `tar | docker cp` the needed
   tree in (excluding `.git`/`node_modules` unless required), run the
   workload, `docker cp` artifacts out, `docker rm`. The VM never touches the
   checkout. (Testcontainers deprecated bind mounts for the same class of
   reason; our own measurements found copying faster than the bind mount.)
2. **If a mount is truly unavoidable**, bind a **disposable copy** under the
   approved temp root (`$TMPDIR/webpresso/scratch/`) — never the live
   worktree — and delete the copy only while no container has touched it.
3. **Share only what the container needs**; prefer a named volume for large or
   hot data.

## When cleanup is refused because files are held

Refuse-and-defer is the correct posture — never work around it:

- Diagnose the holder: `lsof -p <pid>` (a VM process with read-mode handles on
  paths no container mounts is this exact leak class).
- Do **not** `force` removal against a live hold, and do **not** kill the
  system VM process. Stopping containers does not release VM-held handles;
  only a Docker Desktop restart does.
- Record a durable handoff with the exact resume command, then retry after
  the holder clears (Docker restart for VM handles; owning-session end for
  `wp mcp` servers whose cwd pins a worktree — they die with their session;
  `wp mcp doctor` for staleness diagnosis).

## CI exception (do not "fix")

`packages/scripts/ci/run-sandbox-suites.sh` bind-mounts the runner work root
at an identical path inside a **Linux dind** container. That mount shape is
load-bearing (pnpm relative-symlink store layout; sidecar-shared `_work`
volume — see the script header) and runs on a native Linux daemon, not the
macOS VirtioFS path. It is intentional and out of this rule's scope.
