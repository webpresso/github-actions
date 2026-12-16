/**
 * GitHub-token exposure contract for `cloudflare-production.yml`.
 *
 * Ported from the former `.github/workflows/cloudflare-production.contract.test.cjs`.
 */

import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  WORKFLOW_PRODUCTION,
  allSteps,
  dig,
  digString,
  findStepById,
  loadYaml,
  makeTempDir,
  onSection,
  readRepoFile,
  workflowCallInputs,
} from "./helpers.ts";

const workflow = readRepoFile(WORKFLOW_PRODUCTION);

describe("cloudflare-production.yml GitHub auth", () => {
  it("is explicit, opt-in, and scoped to the deploy step", () => {
    expect(workflow).toMatch(
      /deploy_github_token:\n\s+description:[^\n]+\n\s+required: false\n\s+default: false\n\s+type: boolean/u,
    );
    // Deliberately does NOT assert `issues: write`: a called workflow cannot
    // elevate the caller token, so requesting a scope the caller does not grant
    // fails the ENTIRE caller workflow at startup. It was requested but never
    // used, and it silently blocked every fleet release from 2026-07-28.
    expect(workflow).toMatch(
      /permissions:\n\s+contents: read\n\s+packages: read\n\s+id-token: write/u,
    );
    expect(workflow).not.toMatch(/issues: write/u);

    const deployStep = workflow.match(
      /- name: Run caller deploy block through the secret sink[\s\S]*?(?=\n\s+- name:)/u,
    )?.[0];
    if (!deployStep) throw new Error("deploy step must exist");
    expect(deployStep).toMatch(
      /GITHUB_TOKEN: \$\{\{ inputs\.deploy_github_token && secrets\.GITHUB_TOKEN \|\| '' \}\}/u,
    );
    expect(deployStep).toMatch(
      /GH_TOKEN: \$\{\{ inputs\.deploy_github_token && secrets\.GITHUB_TOKEN \|\| '' \}\}/u,
    );

    const beforeDeploy = workflow.slice(0, workflow.indexOf(deployStep));
    const withoutInstallStep = beforeDeploy.replace(
      /- name: Install caller dependencies[\s\S]*?(?=\n\s+- name:)/u,
      "",
    );
    expect(withoutInstallStep).not.toMatch(/deploy_github_token && secrets\.GITHUB_TOKEN/u);
  });
});

describe("cloudflare-production.yml skip_wp_setup break-glass harness", () => {
  it("defaults skip_wp_setup to false, gates setup-wp, and preserves rollback_command and deploy_outputs", () => {
    const parsed = loadYaml(WORKFLOW_PRODUCTION);
    const inputs = workflowCallInputs(parsed);
    expect(dig(inputs, "skip_wp_setup", "type")).toBe("boolean");
    expect(dig(inputs, "skip_wp_setup", "required")).toBe(false);
    expect(dig(inputs, "skip_wp_setup", "default")).toBe(false);
    const skipWpSetupDescription = digString(inputs, "skip_wp_setup", "description") ?? "";
    expect(skipWpSetupDescription.length, "skip_wp_setup must carry a description").toBeGreaterThan(
      0,
    );

    const setupWpStep = allSteps(parsed).find((step) =>
      (digString(step, "uses") ?? "").includes("/setup-wp@"),
    );
    if (!setupWpStep) throw new Error("setup-wp step must exist");
    expect(digString(setupWpStep, "if")).toBe("${{ !inputs.skip_wp_setup }}");

    expect(dig(inputs, "rollback_command", "type")).toBe("string");
    expect(dig(inputs, "rollback_command", "default")).toBe("");
    const rollbackStep = findStepById(parsed, "rollback");
    expect(digString(rollbackStep, "if")).toInclude("inputs.rollback_command != ''");
    expect(dig(rollbackStep, "env", "RELEASE_ID")).toBe("${{ steps.deploy.outputs.release_id }}");

    expect(dig(onSection(parsed), "workflow_call", "outputs", "deploy_outputs", "value")).toBe(
      "${{ jobs.production.outputs.deploy_outputs }}",
    );
    expect(dig(parsed, "jobs", "production", "outputs", "deploy_outputs")).toBe(
      "${{ steps.deploy.outputs.deploy_outputs }}",
    );
  });

  it("masks Doppler secrets via doppler secrets download before doppler run on deploy and rollback when SKIP_WP_SETUP=true, and fails closed on download failure", () => {
    const parsed = loadYaml(WORKFLOW_PRODUCTION);
    const secretConfigRun = digString(findStepById(parsed, "secret_config"), "run") ?? "";
    const deployRun = digString(findStepById(parsed, "deploy"), "run") ?? "";
    const rollbackRun = digString(findStepById(parsed, "rollback"), "run") ?? "";
    expect(secretConfigRun.length, "secret_config step must have a run script").toBeGreaterThan(0);
    expect(deployRun.length, "deploy step must have a run script").toBeGreaterThan(0);
    expect(rollbackRun.length, "rollback step must have a run script").toBeGreaterThan(0);

    const dir = makeTempDir("cf-prod-breakglass-");
    const repoDir = join(dir, "repo");
    const binDir = join(dir, "bin");
    const outFile = join(dir, "github-output");
    const logFile = join(dir, "calls.log");
    mkdirSync(join(repoDir, ".webpresso"), { recursive: true });
    mkdirSync(binDir, { recursive: true });
    writeFileSync(
      join(repoDir, ".webpresso", "secrets.config.json"),
      JSON.stringify({
        schemaVersion: 1,
        providers: { doppler_main: { type: "doppler", project: "webpresso-api" } },
        profiles: { prd: { provider: "doppler_main", environment: "prd" } },
        sinks: { "deploy-wrangler": { allowedOps: ["run"] } },
      }),
    );
    writeFileSync(outFile, "");
    writeFileSync(
      join(binDir, "doppler"),
      [
        "#!/usr/bin/env bash",
        `printf 'doppler:%s\\n' "$*" >> "${logFile}"`,
        'if [ "${1:-}" = "secrets" ] && [ "${2:-}" = "download" ]; then',
        '  if [ "${DOPPLER_DOWNLOAD_FAIL:-}" = "1" ]; then echo "download failed" >&2; exit 1; fi',
        '  printf "%s\\n" \'{"API_KEY":"secret-alpha","MULTILINE":"line-one\\nline-two","EMPTY":""}\'',
        "  exit 0",
        "fi",
        'while [ "$#" -gt 0 ]; do',
        '  if [ "$1" = "--" ]; then shift; exec "$@"; fi',
        "  shift",
        "done",
      ].join("\n") + "\n",
      { mode: 0o755 },
    );
    writeFileSync(
      join(binDir, "wp"),
      `#!/usr/bin/env bash\nprintf 'wp:%s\\n' "$*" >> "${logFile}"\nwhile [ "$#" -gt 0 ]; do\n  if [ "$1" = "--" ]; then shift; exec "$@"; fi\n  shift\ndone\n`,
      { mode: 0o755 },
    );

    execFileSync("bash", ["-c", secretConfigRun], {
      cwd: repoDir,
      env: {
        ...process.env,
        SECRET_PROFILE: "prd",
        SECRET_SINK: "deploy-wrangler",
        GITHUB_OUTPUT: outFile,
      },
    });
    const secretOutputs = Object.fromEntries(
      readFileSync(outFile, "utf8")
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
    expect(secretOutputs["doppler_project"]).toBe("webpresso-api");
    expect(secretOutputs["doppler_config"]).toBe("prd");

    writeFileSync(logFile, "");
    const deployOut = execFileSync("bash", ["-c", deployRun], {
      encoding: "utf8",
      env: {
        PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        DOPPLER_TOKEN: "dp.st.test",
        DOPPLER_PROJECT: secretOutputs["doppler_project"],
        DOPPLER_CONFIG: secretOutputs["doppler_config"],
        SECRET_MANAGER: secretOutputs["manager"],
        SECRET_SINK: "deploy-wrangler",
        SECRET_PROFILE: "prd",
        SKIP_WP_SETUP: "true",
        DEPLOY_COMMAND: "echo deployed",
      },
    });
    const rollbackOut = execFileSync("bash", ["-c", rollbackRun], {
      encoding: "utf8",
      env: {
        PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        DOPPLER_TOKEN: "dp.st.test",
        DOPPLER_PROJECT: secretOutputs["doppler_project"],
        DOPPLER_CONFIG: secretOutputs["doppler_config"],
        SECRET_MANAGER: secretOutputs["manager"],
        SECRET_SINK: "deploy-wrangler",
        SECRET_PROFILE: "prd",
        SKIP_WP_SETUP: "true",
        RELEASE_ID: "rel-123",
        ROLLBACK_COMMAND: "echo rolled-back",
      },
    });

    for (const [out, marker] of [
      [deployOut, "deployed"],
      [rollbackOut, "rolled-back"],
    ] as const) {
      const markerIdx = out.indexOf(marker);
      expect(markerIdx).toBeGreaterThan(-1);
      for (const mask of [
        "::add-mask::secret-alpha",
        "::add-mask::line-one",
        "::add-mask::line-two",
      ]) {
        const maskIdx = out.indexOf(mask);
        expect(maskIdx).toBeGreaterThan(-1);
        expect(maskIdx).toBeLessThan(markerIdx);
      }
      expect(out).not.toInclude("::add-mask::\n");
    }

    expect(readFileSync(logFile, "utf8").trim().split("\n")).toStrictEqual([
      "doppler:secrets download --no-file --format json --project webpresso-api --config prd",
      "doppler:run --project webpresso-api --config prd -- bash -leo pipefail -c echo deployed",
      "doppler:secrets download --no-file --format json --project webpresso-api --config prd",
      "doppler:run --project webpresso-api --config prd -- bash -leo pipefail -c echo rolled-back",
    ]);

    for (const [stepRun, extraEnv] of [
      [deployRun, { DEPLOY_COMMAND: "echo should-not-run" }],
      [rollbackRun, { RELEASE_ID: "rel-123", ROLLBACK_COMMAND: "echo should-not-run" }],
    ] as const) {
      writeFileSync(logFile, "");
      let status = 0;
      try {
        execFileSync("bash", ["-c", stepRun], {
          env: {
            PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
            DOPPLER_TOKEN: "dp.st.test",
            DOPPLER_PROJECT: secretOutputs["doppler_project"],
            DOPPLER_CONFIG: secretOutputs["doppler_config"],
            SECRET_MANAGER: secretOutputs["manager"],
            SECRET_SINK: "deploy-wrangler",
            SECRET_PROFILE: "prd",
            SKIP_WP_SETUP: "true",
            DOPPLER_DOWNLOAD_FAIL: "1",
            ...extraEnv,
          },
          stdio: "pipe",
        });
      } catch (err) {
        status = (err as { status?: number }).status ?? 1;
      }
      expect(status).not.toBe(0);
      expect(readFileSync(logFile, "utf8").trim()).toBe(
        "doppler:secrets download --no-file --format json --project webpresso-api --config prd",
      );
    }

    writeFileSync(logFile, "");
    execFileSync("bash", ["-c", deployRun], {
      env: {
        PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        DOPPLER_TOKEN: "dp.st.test",
        DOPPLER_PROJECT: secretOutputs["doppler_project"],
        DOPPLER_CONFIG: secretOutputs["doppler_config"],
        SECRET_MANAGER: secretOutputs["manager"],
        SECRET_SINK: "deploy-wrangler",
        SECRET_PROFILE: "prd",
        SKIP_WP_SETUP: "false",
        DEPLOY_COMMAND: "echo deployed",
      },
    });
    expect(readFileSync(logFile, "utf8").trim().split("\n")).toStrictEqual([
      "wp:secrets run --sink deploy-wrangler --profile prd -- bash -leo pipefail -c echo deployed",
    ]);
  });
});
