import { describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { projectWorkflow, syncWorkflows, type ReusableWorkflow } from "#forgejo-workflows";
import { REPO_ROOT } from "./helpers.ts";

describe("Forgejo workflow discovery and reusable job privileges", () => {
  it("keeps the complete host directory in sync, including push and tag triggers", () => {
    syncWorkflows(true);
    const dir = join(REPO_ROOT, ".forgejo/workflows");
    expect(readdirSync(dir).sort()).toEqual([
      "changesets-release.yml",
      "cloudflare-preview.yml",
      "cloudflare-production.yml",
      "self-test.yml",
      "update-major-tag.yml",
    ]);
    for (const name of ["self-test.yml", "update-major-tag.yml"]) {
      expect(readFileSync(join(dir, name))).toEqual(
        readFileSync(join(REPO_ROOT, ".github/workflows", name)),
      );
    }
  });

  for (const name of ["cloudflare-preview", "cloudflare-production", "changesets-release"]) {
    it(`preserves ${name} except for the two Forgejo syntax changes`, () => {
      const read = (host: string) =>
        Bun.YAML.parse(
          readFileSync(join(REPO_ROOT, host, "workflows", `${name}.yml`), "utf8"),
        ) as ReusableWorkflow;
      const github = read(".github");
      const forgejo = read(".forgejo");
      expect(github.on.workflow_call.secrets?.wp_entitlement?.required).toBe(false);
      expect(Object.keys(github.jobs)).toHaveLength(1);
      delete github.on.workflow_call.secrets;
      expect(forgejo).toEqual({ ...github, "enable-openid-connect": true });
    });
  }

  it("refuses to widen OIDC or silently drop a required secret", () => {
    const read = (name: string) =>
      readFileSync(join(REPO_ROOT, ".github/workflows", `${name}.yml`), "utf8");
    expect(() => projectWorkflow(read("webpresso-security"))).toThrow("single");
    const preview = read("cloudflare-preview");
    expect(() => projectWorkflow(preview.replace("\non:\n", "\non:\n  push:\n"))).toThrow(
      "only trigger",
    );
    expect(() => projectWorkflow(preview.replace("id-token: write", "id-token: none"))).toThrow(
      "id-token",
    );
    expect(() =>
      projectWorkflow(preview.replace(/(wp_entitlement:\s+required: )false/, "$1true")),
    ).toThrow("optional");
  });
});
