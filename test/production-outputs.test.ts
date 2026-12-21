/**
 * Caller-facing output contract for `cloudflare-production.yml`.
 *
 * The deploy step already materializes whatever the caller's deploy block
 * writes to `$GITHUB_OUTPUT`; this suite pins the two-hop plumbing that makes
 * one of those keys (`deploy_outputs`) visible to a `workflow_call` consumer:
 * step output -> job output -> workflow_call output. Asserted over the parsed
 * YAML structure, never source text.
 */

import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import {
  REPO_ROOT,
  WORKFLOW_PRODUCTION,
  dig,
  digString,
  findStepById,
  loadYaml,
  onSection,
} from "./helpers.ts";

const workflow = loadYaml(WORKFLOW_PRODUCTION);

describe("cloudflare-production.yml deploy_outputs passthrough", () => {
  it("declares a workflow_call output wired to the production job output", () => {
    const output = dig(onSection(workflow), "workflow_call", "outputs", "deploy_outputs");
    expect(digString(output, "value")).toBe("${{ jobs.production.outputs.deploy_outputs }}");
    const description = digString(output, "description") ?? "";
    expect(description.length, "the output must carry a description").toBeGreaterThan(0);
  });

  it("wires the production job output to the deploy step output", () => {
    expect(dig(workflow, "jobs", "production", "outputs", "deploy_outputs")).toBe(
      "${{ steps.deploy.outputs.deploy_outputs }}",
    );
  });
});

const forgejo = join(REPO_ROOT, ".forgejo", "workflows", "cloudflare-production.yml");
for (const path of [WORKFLOW_PRODUCTION, forgejo]) {
  it(`keeps owner naming optional and preserves deployment contracts in ${path}`, () => {
    const source = loadYaml(path);
    const call = dig(onSection(source), "workflow_call");
    expect(dig(call, "inputs", "production_owner")).toMatchObject({
      type: "string",
      required: false,
      default: "",
    });
    const job = dig(source, "jobs", "production");
    expect(dig(job, "name")).toEqual(dig(workflow, "jobs", "production", "name"));
    expect(dig(job, "runs-on")).toBe("${{ inputs.runner }}");
    expect(dig(job, "environment")).toBe("${{ inputs.github_environment }}");
    expect(dig(job, "permissions", "id-token")).toBe("write");
    expect(dig(job, "outputs", "deploy_outputs")).toBe(
      "${{ steps.deploy.outputs.deploy_outputs }}",
    );
    expect(dig(call, "outputs", "deploy_outputs", "value")).toBe(
      "${{ jobs.production.outputs.deploy_outputs }}",
    );
    expect(findStepById(source, "deploy")?.name).toBe(
      "Run caller deploy block through the secret sink",
    );
  });
}
