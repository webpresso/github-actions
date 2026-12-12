---
description: A cheap signal is not evidence
trigger: model_decision
---
# A cheap signal is not evidence

Six failures recur in this repo, and all are **accepting a cheap signal in place of the real proof.** Each rule below was earned by shipping the mistake.

## 1. If the assertion is about a SET, derive it

Never hand-list members a machine can enumerate; `grep` is complete, reading is not.

```ts
// WRONG — proves one hand-picked file
expect(rootBuild).toContain("tshy && ./bin/wp format --files package.json &&");

// RIGHT — derive the set and assert over all members
const tshyPackages = readdirSync(packagesDir, { withFileTypes: true }).filter(
  /* … build script contains tshy … */
);
expect(tshyPackages.length).toBeGreaterThan(0); // prevents vacuous pass
expect(tshyPackages.filter(missingRestore)).toStrictEqual([]);
```

**Always assert the derived set is non-empty.** Empty scans pass vacuously (`wp audit tech-debt` reported `ok: true, checked: 0` for its entire existence). Real misses: root-only assertions left two manifests unprotected; hand-listing found 3 of 5 writers and checked 1 of 5 tech-debt files.

## 2. A probe must be shown to bite before a clean result counts

**A probe that cannot trigger the failure is indistinguishable from a fix.** Establish the negative control first: make it fail for the right reason, then trust green. Two useless probes: perturbing a manifest _without_ a trailing newline (measuring the author's write), and perturbing an untouched export subpath (tolerant no-op). Only a probe targeting what the normalizer rewrites is evidence. **A clean result from an idle run (`if (normalized !== manifest)`) is not evidence** — force real work first.

## 3. Assert over parsed structure, not source text

Config files contain prose _about_ the config; text assertions match prose.

```ts
// WRONG — matches the comment explaining why `edited` is absent
expect(workflow).not.toContain("edited");

// RIGHT — parse the config, not the prose
expect(parse(workflow).on.pull_request.types).toStrictEqual(["opened", "synchronize", "reopened"]);
```

Source-text locators (`source.indexOf('runFormat({ files: ["package.json"]')`) also break once a second occurrence appears. **Anchor on unique structure or parse.**

## 4. For a load-bearing external claim, read the installed source

Changelogs summarise; when a claim would delete working code, read `node_modules/`. tshy's changelog says _"Preserve indentation/newlines in `package.json`"_, which seems to license deleting four restore hooks, but the installed dependency says otherwise:

<!-- Quoted verbatim from the installed dependency. Kept as `text` so the
     formatter cannot normalise the quoting and turn a citation into a
     paraphrase — which is the failure this very section warns about. -->

```text
// polite-json stringify()
return space ? (nl === '\n' ? res : res.split('\n').join(nl)) + nl : res;
```

It **always** appends for an indented manifest ("preserve newlines" means LF vs CRLF style). Check too that a doc's actionable section agrees with its body (e.g. a dead model id kept in "How to apply").

## 5. Never truncate a failure list

`| tail -4` on `wp audit guardrails` hides violations (`audit-core.ts` reports all), turning one diagnosis into rounds of archaeology. Likewise `gh run view --log-failed` returns **empty** mid-run (`0` errors is meaningless); use `gh api repos/<owner>/<repo>/actions/jobs/<id>/logs` and **print the line count**.

## 6. Prove the mechanism on the real installed or deployed artifact

Name no cause without executing the failing path against the real binary, module, or service; if an explanation is disproved, return to the repro rather than inventing another story. **Source/unit tests passing is not proof that the installed binary, built package, or deployed service clears the failure** — exercise the actual target entry point against the original repro, or report `artifact: unverified`.

**The test for evidence:** name the command against the real target that would catch you being wrong, and confirm you ran it.
