---
description: Do not guard the absence of something you removed
trigger: model_decision
---
# Do not guard the absence of something you removed

When you delete a dependency, a file, a flag, or a deprecated code path, do
**not** add a test asserting it stays gone.

```ts
// NO — scaffolding for a one-time event
expect(source).not.toContain("@webpresso/cli-contract");
expect(packageJson).not.toContain("@webpresso/cli-contract");
expect(globSync("src/legacy/**")).toEqual([]);
```

Assert the **new** state instead:

```ts
// YES — fails whenever the real invariant drifts
expect(source).toContain("#cli/bundle/contract.js");
```

## Why

A removal happens once. After the PR lands, an absence assertion can only fail
if someone deliberately reintroduces the exact string — which review catches
anyway. It never fires again, so it is not a regression guard; it is a
permanent record of a past decision, written in the one place that costs
runtime on every suite.

Worse, it is **weaker than it looks**. `not.toContain(X)` passes for a file
that dropped the import entirely, for a file that was deleted, and for a file
that was renamed — states the guard was never meant to bless. A positive
assertion on the replacement fails in all three.

Absence assertions also accumulate. Each deprecation adds one, none is ever
removed, and the suite slowly fills with checks describing software that no
longer exists.

## The one shape that is legitimate

Assert absence only when reintroduction is **plausible, automatic, and
harmful** — a generator that could re-emit the thing, a lockfile a bot
refreshes, a projection rebuilt from a template. There the risk is a machine
writing it back, not a human retyping it.

Even then, prefer the positive form when one exists: assert the generator's
current output rather than a substring it must never contain.

## Related

- `catalog/agent/rules/evidence-discipline.md` — a guard asserting a token is
  merely present, when the claim is about a whole set, is the same failure in
  the other direction.
- `catalog/agent/rules/ts-coding-conventions.md` — assertions prove behavior,
  not incidental text.
