/**
 * Structural contracts over the reusable workflow / composite action YAML:
 * pins, permissions, secret-sink scoping, toolchain wiring, README parity.
 *
 * Ported from the former `test/workflow_contract_test.rb`.
 */

import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import {
  ACTION_TOOLCHAIN,
  BUN_BIN,
  CANONICAL_PIN_WORKFLOW,
  EXACT_SEMVER_RE,
  FULL_SHA_USES_RE,
  NON_TOOLCHAIN_WORKFLOWS,
  README_PATH,
  REMOTE_WAIT_FOR_CHECKS_PREFIX,
  REPO_ROOT,
  SETUP_TOOLCHAIN_USES,
  SETUP_WP_ENTITLEMENT_EXPRESSION,
  SETUP_WP_USES,
  setupWpVersionDefault,
  SETUP_WP_VERSION_EXPRESSION,
  SETUP_WP_WORKFLOWS,
  WAIT_FOR_CHECKS_USES_RE,
  WP_ENTITLEMENT_SECRET,
  WP_VERSION_INPUT,
  WORKFLOW_PREVIEW,
  WORKFLOW_PRODUCTION,
  WORKFLOW_RELEASE,
  WORKFLOW_SECURITY,
  WORKFLOW_SELF_TEST,
  WORKFLOW_UPDATE_MAJOR_TAG,
  allSteps,
  allStepsAnywhere,
  allUses,
  asRecord,
  dig,
  digString,
  extractHeredocs,
  extractUses,
  findStepById,
  isSetupWpUses,
  isToolchainUses,
  jsSyntaxCheck,
  loadYaml,
  makeTempDir,
  nodeSyntaxCheck,
  onSection,
  readRepoFile,
  stepsOf,
  workflowAndActionPaths,
  workflowCallInputs,
  workflowCallSecrets,
  workflowPaths,
  type YamlRecord,
} from "./helpers.ts";

/** The self-test.yml job that resolves the reusable workflows' remote setup-wp pin. */
const SETUP_WP_REMOTE_PIN_JOB = "setup-wp-remote-pin";

const DEPLOY_WORKFLOWS: ReadonlyArray<readonly [string, string]> = [
  [WORKFLOW_PREVIEW, "preview"],
  [WORKFLOW_PRODUCTION, "production"],
];

function usesOfStep(step: YamlRecord): string | undefined {
  return digString(step, "uses");
}

function stepScript(step: Record<string, unknown> | undefined): string {
  const script = step?.["run"];
  if (typeof script !== "string" || !script) throw new Error("Missing workflow step script");
  return script;
}

function stepUses(path: string): readonly string[] {
  return extractUses(allSteps(loadYaml(path)));
}

function envKeys(node: YamlRecord | undefined): readonly string[] {
  const env = dig(node, "env");
  return env === undefined ? [] : Object.keys(asRecord(env, "env"));
}

describe("deploy workflow bootstrap contract", () => {
  it("preview workflow declares required sink inputs, id-token write, and pinned bootstrap actions", () => {
    const workflow = loadYaml(WORKFLOW_PREVIEW);
    const inputs = workflowCallInputs(workflow);
    expect(dig(inputs, "secret_profile", "required")).toBe(true);
    expect(dig(inputs, "secret_sink", "required")).toBe(true);
    expect(dig(inputs, "github_environment", "required")).toBe(true);
    expect(dig(workflowCallSecrets(workflow), "ci_secret_provider_token", "required")).toBe(false);
    expect(dig(inputs, "doppler_identity_id", "type")).toBe("string");
    expect(dig(workflow, "jobs", "preview", "permissions", "id-token")).toBe("write");
    expect(dig(workflow, "jobs", "preview", "environment")).toBe(
      "${{ inputs.github_environment }}",
    );
    expect(stepUses(WORKFLOW_PREVIEW)).toContain(
      "DopplerHQ/cli-action@4819d808ab99e5cde19a0637a16536a4038fad73",
    );
    expect(stepUses(WORKFLOW_PREVIEW)).toContain(SETUP_TOOLCHAIN_USES);
  });

  it("production workflow declares required sink inputs, id-token write, and pinned bootstrap actions", () => {
    const workflow = loadYaml(WORKFLOW_PRODUCTION);
    const inputs = workflowCallInputs(workflow);
    expect(dig(inputs, "secret_profile", "required")).toBe(true);
    expect(dig(inputs, "secret_sink", "required")).toBe(true);
    expect(dig(inputs, "github_environment", "required")).toBe(true);
    expect(dig(workflowCallSecrets(workflow), "ci_secret_provider_token", "required")).toBe(false);
    expect(dig(inputs, "doppler_identity_id", "type")).toBe("string");
    expect(dig(workflow, "jobs", "production", "permissions", "id-token")).toBe("write");
    expect(dig(workflow, "jobs", "production", "environment")).toBe(
      "${{ inputs.github_environment }}",
    );
    expect(stepUses(WORKFLOW_PRODUCTION)).toContain(
      "DopplerHQ/cli-action@4819d808ab99e5cde19a0637a16536a4038fad73",
    );
    expect(stepUses(WORKFLOW_PRODUCTION)).toContain(SETUP_TOOLCHAIN_USES);
  });

  it("deploy workflows allow callers to pin a trusted checkout", () => {
    for (const [path, jobName] of DEPLOY_WORKFLOWS) {
      const workflow = loadYaml(path);
      expect(dig(workflowCallInputs(workflow), "checkout_ref", "default")).toBe("");

      const checkout = allSteps(workflow).find(
        (step) => usesOfStep(step) === "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      );
      expect(digString(checkout, "with", "ref"), path).toStartWith("${{ inputs.checkout_ref ||");
      expect(dig(workflow, "jobs", jobName, "environment")).toBe(
        "${{ inputs.github_environment }}",
      );
    }
  });

  it("keeps full commit ancestry for shared main Preview without fetching historical blobs", () => {
    const checkout = allSteps(loadYaml(WORKFLOW_PREVIEW)).find(
      (step) => usesOfStep(step) === "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    );
    expect(digString(checkout, "with", "fetch-depth")).toBe(
      "${{ inputs.lane == 'preview_main' && '0' || '1' }}",
    );
    expect(digString(checkout, "with", "filter")).toBe(
      "${{ inputs.lane == 'preview_main' && 'blob:none' || '' }}",
    );
    expect(dig(checkout, "with", "persist-credentials")).toBe(false);
  });
});

describe("secret-sink boundary", () => {
  it("deploy workflows never export profiles or runtime secrets job-wide", () => {
    for (const [path, jobName] of DEPLOY_WORKFLOWS) {
      const workflow = loadYaml(path);
      const job = dig(workflow, "jobs", jobName);
      const leaking = envKeys(job === undefined ? undefined : asRecord(job, jobName)).filter(
        (name) => /(?:TOKEN|PASSWORD|_KEY)$/u.test(name),
      );
      expect(leaking, path).toStrictEqual([]);

      const contents = readRepoFile(path);
      expect(contents).not.toInclude("inject-env-vars");
      expect(contents).not.toInclude("DopplerHQ/secrets-fetch-action@");
      expect(contents).not.toInclude("Infisical/secrets-action@");
      expect(contents).not.toInclude("CLOUDFLARE_API_TOKEN");
      expect(contents).not.toInclude("PULUMI_ACCESS_TOKEN");
    }
  });

  it("provider auth is scoped to secret-gated mutation steps", () => {
    const allowedByWorkflow: ReadonlyArray<readonly [string, readonly string[]]> = [
      [WORKFLOW_PREVIEW, ["deploy", "destroy", "rollback"]],
      [WORKFLOW_PRODUCTION, ["deploy", "rollback"]],
    ];

    for (const [path, allowedIds] of allowedByWorkflow) {
      const workflow = loadYaml(path);
      const steps = allSteps(workflow);

      const tokenSteps = steps.filter((step) => envKeys(step).includes("DOPPLER_TOKEN"));
      expect(tokenSteps.length, path).toBeGreaterThan(0);
      const unexpected = tokenSteps
        .map((step) => step["id"])
        .filter((id): id is string => typeof id === "string")
        .filter((id) => !allowedIds.includes(id));
      expect(unexpected, path).toStrictEqual([]);

      const providerSecretSteps = steps.filter((step) =>
        JSON.stringify(step).includes("secrets.ci_secret_provider_token"),
      );
      expect(
        providerSecretSteps.map((step) => step["id"]),
        path,
      ).toStrictEqual([...allowedIds]);

      for (const id of ["install", "verify", "smoke"]) {
        const step = findStepById(workflow, id);
        if (step === undefined) {
          continue;
        }
        const expected =
          id === "install"
            ? ["GITHUB_TOKEN", "NODE_AUTH_TOKEN", "INSTALL_COMMAND"]
            : [`${id.toUpperCase()}_COMMAND`];
        expect(
          envKeys(step),
          `${path} ${id} must remain provider-runtime-secretless`,
        ).toStrictEqual(expected);
      }
    }
  });

  it("deploy workflows validate the sink and fail closed for Infisical", () => {
    for (const [path] of DEPLOY_WORKFLOWS) {
      const contents = readRepoFile(path);
      expect(contents).toInclude("Missing workflow_call input secret_sink.");
      expect(contents).toInclude('Unknown secret sink "${secretSink}"');
      expect(contents).toInclude("does not allow the run operation");
      expect(contents).toInclude('Unknown secret profile "${secretProfile}"');
      expect(contents).toInclude(
        "Infisical is not supported by the sink-scoped reusable deploy harness",
      );
    }
  });

  it("Doppler OIDC exchanges for a masked short-lived token only", () => {
    for (const [path] of DEPLOY_WORKFLOWS) {
      const contents = readRepoFile(path);
      expect(contents).toInclude("id: doppler_oidc");
      expect(contents).toInclude("ACTIONS_ID_TOKEN_REQUEST_URL");
      expect(contents).toInclude("https://api.doppler.com/v3/auth/oidc");
      expect(contents.split("https://api.doppler.com/v3/auth/oidc").length - 1).toBe(1);
      expect(contents).toInclude("::add-mask::");
      expect(contents).toInclude("token=${token}");
      expect(contents).not.toInclude("inject-env-vars");
    }
  });

  it("mutation commands run only through the caller-selected secret sink", () => {
    for (const [path] of DEPLOY_WORKFLOWS) {
      const contents = readRepoFile(path);
      expect(contents).toInclude(
        'wp secrets run --sink "${SECRET_SINK}" --profile "${SECRET_PROFILE}" -- bash -leo pipefail -c',
      );
      expect(contents).not.toMatch(
        /^\s+bash -leo pipefail -c "\$(?:DEPLOY|DESTROY|ROLLBACK)_COMMAND"$/mu,
      );
    }
  });

  it("smoke failure runs the optional rollback and still fails the run", () => {
    for (const [path] of DEPLOY_WORKFLOWS) {
      const workflow = loadYaml(path);
      expect(dig(workflowCallInputs(workflow), "rollback_command", "default")).toBe("");

      const deploy = findStepById(workflow, "deploy");
      const smoke = findStepById(workflow, "smoke");
      const rollback = findStepById(workflow, "rollback");
      const failureGate = findStepById(workflow, "smoke_failure");

      expect(dig(deploy, "env", "DEPLOY_COMMAND"), path).toBe("${{ inputs.deploy_command }}");
      expect(smoke?.["continue-on-error"], path).toBe(true);
      expect(digString(rollback, "if")).toInclude("steps.deploy.outcome == 'success'");
      expect(digString(rollback, "if")).toInclude("steps.smoke.outcome == 'failure'");
      expect(dig(rollback, "env", "RELEASE_ID")).toBe("${{ steps.deploy.outputs.release_id }}");
      expect(digString(failureGate, "if")).toInclude("steps.smoke.outcome == 'failure'");
      expect(digString(failureGate, "run")).toInclude("exit 1");
    }
  });
});

describe("embedded workflow scripts", () => {
  it("every embedded node program in the deploy workflows parses", () => {
    for (const [path] of DEPLOY_WORKFLOWS) {
      const programs = extractHeredocs(readRepoFile(path));
      expect(programs.length, path).toBeGreaterThan(0);
      for (const program of programs) {
        const result = jsSyntaxCheck(program.body);
        expect(
          result.status,
          `${path} contains invalid embedded JavaScript:\n${result.stderr}`,
        ).toBe(0);
        if (program.opener.includes("${JS_CMD}")) {
          const nodeRes = nodeSyntaxCheck(program.body);
          expect(
            nodeRes.status,
            `${path} pre-toolchain fallback fails node --check:\n${nodeRes.stderr}`,
          ).toBe(0);
        }
      }
    }
  });

  it("the Doppler OIDC helper is shared and exchanges only provider auth", () => {
    const helperFor = (path: string): string => {
      const helpers = extractHeredocs(readRepoFile(path)).filter((heredoc) =>
        heredoc.opener.includes("DOPPLER_OIDC_HELPER"),
      );
      expect(helpers.length, path).toBe(1);
      return helpers[0]?.body ?? "";
    };

    const previewHelper = helperFor(WORKFLOW_PREVIEW);
    const productionHelper = helperFor(WORKFLOW_PRODUCTION);
    expect(previewHelper).toStrictEqual(productionHelper);

    const directory = makeTempDir("doppler-oidc-contract-");
    const helperPath = join(directory, "exchange.cjs");
    const preloadPath = join(directory, "mock-fetch.cjs");
    const outputPath = join(directory, "github-output");
    writeFileSync(helperPath, previewHelper);
    writeFileSync(
      preloadPath,
      [
        "global.fetch = async (url, options = {}) => {",
        '  if (url === "https://github.example.test/oidc") {',
        '    if (options.headers?.Authorization !== "Bearer request-token") {',
        '      throw new Error("missing GitHub request authorization");',
        "    }",
        '    return { ok: true, status: 200, json: async () => ({ value: "github-oidc-token" }) };',
        "  }",
        '  if (url === "https://api.doppler.com/v3/auth/oidc") {',
        '    const body = JSON.parse(options.body ?? "{}");',
        '    if (body.identity !== "identity-id" || body.token !== "github-oidc-token") {',
        '      throw new Error("invalid Doppler exchange payload");',
        "    }",
        '    return { ok: true, status: 200, json: async () => ({ token: "dp.said.short-lived" }) };',
        "  }",
        "  throw new Error(`unexpected URL: ${url}`);",
        "};",
        "",
      ].join("\n"),
    );

    const stdout = execFileSync(BUN_BIN, ["--preload", preloadPath, helperPath], {
      encoding: "utf8",
      env: {
        ...process.env,
        ACTIONS_ID_TOKEN_REQUEST_URL: "https://github.example.test/oidc",
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
        DOPPLER_IDENTITY_ID: "identity-id",
        GITHUB_OUTPUT: outputPath,
      },
    });

    expect(stdout).toInclude("::add-mask::github-oidc-token");
    expect(stdout).toInclude("::add-mask::dp.said.short-lived");
    expect(readRepoFile(outputPath)).toBe("token=dp.said.short-lived\n");
  });
});

describe("shared toolchain wiring", () => {
  it("the release workflow uses the shared toolchain setup", () => {
    const steps = stepsOf(dig(loadYaml(WORKFLOW_RELEASE), "jobs", "release"));
    expect(extractUses(steps)).toContain(SETUP_TOOLCHAIN_USES);
    expect(readRepoFile(WORKFLOW_RELEASE)).toInclude("bun run version");
  });

  it("the shared toolchain action is fully pinned", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    expect(dig(action, "runs", "using")).toBe("composite");
    const inputs = asRecord(dig(action, "inputs"), "toolchain inputs");
    const steps = stepsOf(dig(action, "runs"));
    const usesValues = extractUses(steps);
    expect(digString(inputs["install-node"], "default")).toBe("true");
    expect(digString(inputs["node-version"], "default")).toBe("26.13.0");
    expect(digString(inputs["bun-version"], "default")).toBe("1.4.4");
    // package-manager-cache is kept for caller compatibility, defaults false,
    // and is ignored: setup-node always receives false.
    expect(digString(inputs["package-manager-cache"], "default")).toBe("false");
    expect(digString(inputs["package-manager-cache"], "description")).toInclude("ignored");
    expect(usesValues).toContain("actions/setup-node@820762786026740c76f36085b0efc47a31fe5020");
    expect(usesValues).toContain("oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6");
    expect(dig(action, "outputs", "store_started_empty", "value")).toBe(
      "${{ steps.bun_cache.outputs.store_started_empty }}",
    );
    expect(digString(action, "outputs", "store_started_empty", "description")).toInclude(
      "Bun install cache",
    );

    const setupNodeSteps = steps.filter(
      (step) => usesOfStep(step) === "actions/setup-node@820762786026740c76f36085b0efc47a31fe5020",
    );
    expect(setupNodeSteps.length).toBe(1);
    const setupNode = setupNodeSteps[0];
    expect(digString(setupNode, "if")).toBe(
      "${{ inputs.install-node == 'true' && steps.resolve_node.outputs.found != 'true' }}",
    );
    expect(dig(setupNode, "with", "node-version")).toBe("${{ inputs.node-version }}");
    expect(dig(setupNode, "with", "package-manager-cache")).toBe(false);
    expect(dig(setupNode, "with", "cache")).toBe(undefined);

    const setupBun = steps.find(
      (step) => usesOfStep(step) === "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6",
    );
    expect(digString(setupBun, "if")).toBe(
      "${{ inputs.install-bun == 'true' && steps.resolve_bun.outputs.found != 'true' }}",
    );
    expect(dig(setupBun, "with", "bun-version")).toBe("${{ inputs.bun-version }}");
    for (const value of usesValues) {
      if (value.startsWith("./")) {
        continue;
      }
      expect(value, `expected full SHA pin for ${value}`).toMatch(FULL_SHA_USES_RE);
    }
  });

  it("the shared toolchain action uses catalog-aware Vite+ setup", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    const setupVp = stepsOf(dig(action, "runs")).find(
      (step) =>
        usesOfStep(step) === "voidzero-dev/setup-vp@49c3e4e92c52e7f8392712a9267bbe71c5ab30e5",
    );

    expect(digString(setupVp, "if")).toBe("${{ steps.resolve_vp.outputs.found != 'true' }}");
    expect(dig(setupVp, "env", "BUN_CONFIG_REGISTRY")).toBe("https://registry.npmjs.org/");
    expect(dig(setupVp, "with", "run-install")).toBe(false);
    expect(Object.keys(asRecord(dig(action, "inputs"), "inputs"))).not.toContain(
      "cli-global-packages",
    );
    expect(readRepoFile(ACTION_TOOLCHAIN)).not.toInclude("npm install -g");
  });

  it("reusable workflows do not request the removed global CLI input", () => {
    for (const path of workflowPaths()) {
      const contents = readRepoFile(path);
      expect(contents, path).not.toInclude("/tmp/webpresso-cli-globals");
      expect(contents, `${path} should not install globals from cat output inline`).not.toMatch(
        /npm\s+install\s+-g\s+\$\(cat\s+[^)]*\)/u,
      );

      if (NON_TOOLCHAIN_WORKFLOWS.includes(path)) {
        continue;
      }

      const toolchainSteps = allSteps(loadYaml(path)).filter(
        (step) => usesOfStep(step) === SETUP_TOOLCHAIN_USES,
      );
      expect(toolchainSteps.length, path).toBeGreaterThan(0);
      for (const step of toolchainSteps) {
        const withKeys =
          step["with"] === undefined ? [] : Object.keys(asRecord(step["with"], "with"));
        expect(withKeys, path).not.toContain("cli-global-packages");
      }
    }
  });

  it("every reusable toolchain workflow uses caller-versioned wp setup", () => {
    const candidatePaths = workflowPaths().filter(
      (path) => !NON_TOOLCHAIN_WORKFLOWS.includes(path),
    );
    const toolchainPaths = candidatePaths.filter((path) =>
      allUses(loadYaml(path)).includes(SETUP_TOOLCHAIN_USES),
    );
    expect(toolchainPaths).toStrictEqual(candidatePaths);

    for (const path of toolchainPaths) {
      const workflow = loadYaml(path);
      expect(Object.keys(workflowCallInputs(workflow)), path).not.toContain("agent_kit_version");

      let setupWpCount = 0;
      for (const job of Object.values(asRecord(dig(workflow, "jobs"), "jobs"))) {
        const steps = stepsOf(job);
        steps.forEach((step, index) => {
          if (usesOfStep(step) !== SETUP_WP_USES) {
            return;
          }
          setupWpCount += 1;
          const toolchainIndex = steps.findIndex(
            (candidate) => usesOfStep(candidate) === SETUP_TOOLCHAIN_USES,
          );
          expect(toolchainIndex, path).toBeGreaterThanOrEqual(0);
          expect(toolchainIndex, path).toBeLessThan(index);
          expect(digString(step, "with", "version"), path).toBe(SETUP_WP_VERSION_EXPRESSION);
        });
      }
      expect(setupWpCount, path).toBeGreaterThan(0);

      const contents = readRepoFile(path);
      expect(contents, path).not.toMatch(/@webpresso\/agent-kit@/u);
      expect(contents, path).not.toInclude("agent_kit_version");
    }
  });
});

describe("pin consistency", () => {
  // First-party action references are immutable reviewed merge SHAs. This
  // repository intentionally has no tags; these shape and cross-reference
  // checks do not establish tag provenance (which applies to third-party pins).
  // The setup-wp SHA, the toolchain SHA, and the wp version each live at
  // many irreducible YAML sites. Asserting literals here would make this file
  // one more site every pin bump has to edit, so the expectation is
  // derived from the canonical workflow at runtime and what is asserted is
  // cross-site agreement plus value shape.
  it("derives the canonical pins from a single workflow and they are correctly shaped", () => {
    expect(CANONICAL_PIN_WORKFLOW).toBe(WORKFLOW_PRODUCTION);
    expect(SETUP_TOOLCHAIN_USES).toMatch(FULL_SHA_USES_RE);
    expect(SETUP_TOOLCHAIN_USES).toStartWith(
      "webpresso/github-actions/.github/actions/setup-webpresso-toolchain@",
    );
    expect(SETUP_WP_USES).toMatch(FULL_SHA_USES_RE);
    expect(SETUP_WP_USES).toStartWith("webpresso/github-actions/.github/actions/setup-wp@");
    expect(setupWpVersionDefault()).toMatch(EXACT_SEMVER_RE);
  });

  it("every setup-webpresso-toolchain reference in the repo is the same full-SHA pin", () => {
    const references = workflowAndActionPaths().flatMap((path) =>
      allUses(loadYaml(path)).filter((value) => isToolchainUses(value)),
    );
    expect(references.length).toBeGreaterThan(0);
    expect([...new Set(references)]).toStrictEqual([SETUP_TOOLCHAIN_USES]);
  });

  it("setup-webpresso-toolchain and wait-for-checks pins never point to a pre-Bun commit containing pnpm/action-setup", () => {
    const preBunShas = new Set(["5156d9e646c18a13f2d76360680479dbc73843ae"]);

    const toolchainRefs = workflowAndActionPaths().flatMap((path) =>
      allUses(loadYaml(path)).filter((value) => isToolchainUses(value)),
    );
    expect(toolchainRefs.length).toBeGreaterThan(0);
    expect([...new Set(toolchainRefs)]).toStrictEqual([SETUP_TOOLCHAIN_USES]);

    const toolchainSha = SETUP_TOOLCHAIN_USES.split("@")[1] ?? "";
    expect(toolchainSha).toMatch(/^[0-9a-f]{40}$/u);
    expect(preBunShas.has(toolchainSha)).toBe(false);

    const waitForChecksRefs = workflowAndActionPaths().flatMap((path) =>
      allUses(loadYaml(path)).filter(
        (value) => WAIT_FOR_CHECKS_USES_RE.test(value) && !value.startsWith("./"),
      ),
    );
    expect(waitForChecksRefs.length).toBeGreaterThan(0);
    const uniqueWaitRefs = [...new Set(waitForChecksRefs)];
    expect(uniqueWaitRefs).toHaveLength(1);
    expect(uniqueWaitRefs[0]).toStartWith(REMOTE_WAIT_FOR_CHECKS_PREFIX);
    expect(uniqueWaitRefs[0]).toMatch(FULL_SHA_USES_RE);
    const waitSha = (uniqueWaitRefs[0] ?? "").split("@")[1] ?? "";
    expect(preBunShas.has(waitSha)).toBe(false);

    // Current toolchain action on disk must remain Bun-native without pnpm/action-setup.
    const currentToolchain = readRepoFile(ACTION_TOOLCHAIN);
    expect(currentToolchain).not.toInclude("pnpm/action-setup");
    expect(currentToolchain).toInclude("oven-sh/setup-bun");

    // In full git history (e.g. local repo and contract-tests fetch-depth: 0),
    // prove the exact pinned commit SHA itself has no pnpm/action-setup.
    const isShallow =
      execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
      }).trim() === "true";

    let commitPresent = false;
    try {
      execFileSync("git", ["cat-file", "-e", `${toolchainSha}^{commit}`], {
        cwd: REPO_ROOT,
        stdio: "ignore",
      });
      commitPresent = true;
    } catch {
      commitPresent = false;
    }

    if (!isShallow) {
      expect(commitPresent, `pinned commit ${toolchainSha} must exist in git history`).toBe(true);
    }
    if (commitPresent) {
      const pinnedToolchain = execFileSync(
        "git",
        ["show", `${toolchainSha}:.github/actions/setup-webpresso-toolchain/action.yml`],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );
      expect(pinnedToolchain).not.toInclude("pnpm/action-setup");
      expect(pinnedToolchain).toInclude("oven-sh/setup-bun");
    }
  });

  it("every setup-wp reference in the repo is the same full-SHA pin", () => {
    const references = workflowAndActionPaths().flatMap((path) =>
      allUses(loadYaml(path)).filter((value) => isSetupWpUses(value)),
    );
    expect(references.length).toBeGreaterThan(0);
    expect([...new Set(references)]).toStrictEqual([SETUP_WP_USES]);
  });

  it("every setup-wp step installs the caller's wp_version and forwards wp_auth and wp_entitlement", () => {
    // self-test.yml's remote-pin job is not a caller surface; its fixed
    // version is asserted by its own test below.
    const callerPaths = workflowAndActionPaths().filter((path) => path !== WORKFLOW_SELF_TEST);
    const setupWpSteps = callerPaths.flatMap((path) =>
      allStepsAnywhere(loadYaml(path))
        .filter((step) => {
          const uses = usesOfStep(step);
          return uses !== undefined && isSetupWpUses(uses);
        })
        .map((step) => [path, step] as const),
    );
    expect(setupWpSteps.map(([path]) => path)).toStrictEqual([...SETUP_WP_WORKFLOWS].sort());
    for (const [path, step] of setupWpSteps) {
      expect(step["with"], path).toStrictEqual({
        version: SETUP_WP_VERSION_EXPRESSION,
        auth: "${{ inputs.wp_auth }}",
        entitlement: SETUP_WP_ENTITLEMENT_EXPRESSION,
      });
    }
  });
});

// Wave 2 of blueprint setup-wp-account-auth: the reusable workflows expose
// the login-only caller surface while every pre-floor caller keeps working.
describe("login-only wp caller surface", () => {
  it("every wp workflow declares optional wp_version and wp_auth inputs with shared defaults", () => {
    for (const path of SETUP_WP_WORKFLOWS) {
      const input = dig(workflowCallInputs(loadYaml(path)), WP_VERSION_INPUT);
      expect(dig(input, "type"), path).toBe("string");
      expect(dig(input, "required"), path).toBe(false);
      expect(dig(input, "default"), path).toBe(setupWpVersionDefault());

      const authInput = dig(workflowCallInputs(loadYaml(path)), "wp_auth");
      expect(dig(authInput, "type"), path).toBe("string");
      expect(dig(authInput, "required"), path).toBe(false);
      expect(dig(authInput, "default"), path).toBe("auto");
    }
  });

  // setup-wp installs only releases that publish the per-target install
  // archive (0.0.16 or later; 0.0.6, 0.0.9, 0.0.10 and 0.0.13 publish flat
  // binaries). The default must also be the release the self-test live job
  // installs through the in-repo action on every pull request, so an
  // uninstallable default cannot merge green.
  it("the wp_version default is the archive-publishing release the live self-test installs", () => {
    const fallback = setupWpVersionDefault();
    expect(fallback).toMatch(EXACT_SEMVER_RE);
    expect(
      Bun.semver.order(fallback, "0.0.16"),
      `${fallback} predates the install-archive contract`,
    ).toBeGreaterThanOrEqual(0);

    const liveSkip = dig(loadYaml(WORKFLOW_SELF_TEST), "jobs", "setup-wp-live-skip");
    const liveSetup = stepsOf(liveSkip).find(
      (step) => step["uses"] === "./.github/actions/setup-wp",
    );
    expect(digString(liveSetup, "with", "version")).toBe(fallback);
  });

  it("every wp workflow declares an optional wp_entitlement secret", () => {
    for (const path of SETUP_WP_WORKFLOWS) {
      const secret = dig(workflowCallSecrets(loadYaml(path)), WP_ENTITLEMENT_SECRET);
      expect(dig(secret, "required"), path).toBe(false);
    }
  });

  // The break-glass entitlement is a credential: it may reach setup-wp, which
  // masks it before any output, and nothing else (no env, run, if or other
  // action input).
  it("secrets.wp_entitlement appears nowhere but the setup-wp entitlement input", () => {
    for (const path of workflowAndActionPaths()) {
      const occurrences = readRepoFile(path).split(`secrets.${WP_ENTITLEMENT_SECRET}`).length - 1;
      const sinks = allStepsAnywhere(loadYaml(path)).filter((step) => {
        const uses = usesOfStep(step);
        return (
          uses !== undefined &&
          isSetupWpUses(uses) &&
          digString(step, "with", "entitlement") === SETUP_WP_ENTITLEMENT_EXPRESSION
        );
      }).length;
      expect(occurrences, path).toBe(sinks);
    }
  });

  // id-token: write is job-wide: every later step can mint an OIDC token for
  // any audience and read the CI entitlement. It belongs on exactly the jobs
  // that run wp (preview and production also exchange it with Doppler), never
  // on a workflow-level block and never on a job without setup-wp. The one
  // exception is self-test.yml's remote-pin job, whose proof depends on
  // running without an id-token.
  it("id-token: write is granted on exactly the jobs that install wp", () => {
    for (const path of workflowPaths()) {
      const workflow = loadYaml(path);
      expect(dig(workflow, "permissions", "id-token"), path).toBe(undefined);
      for (const [name, job] of Object.entries(asRecord(dig(workflow, "jobs"), "jobs"))) {
        const installsWp = stepsOf(job).some((step) => {
          const uses = usesOfStep(step);
          return uses !== undefined && isSetupWpUses(uses);
        });
        const signsIn =
          installsWp && !(path === WORKFLOW_SELF_TEST && name === SETUP_WP_REMOTE_PIN_JOB);
        const grant = dig(job, "permissions", "id-token");
        expect(grant, `${path} job ${name}`).toBe(signsIn ? "write" : undefined);
      }
    }
  });

  // The grant reaches every step of the job, so every action not owned by
  // this repository (or actions/checkout) that runs under it is listed here
  // deliberately: Doppler's CLI installer in the deploy jobs and the
  // changesets action that publishes in the release job. The security
  // workflow's scanners run in a separate job without the grant.
  it("third-party actions run under id-token: write only where listed", () => {
    const allowed: Record<string, readonly string[]> = {
      [WORKFLOW_PREVIEW]: ["DopplerHQ/cli-action"],
      [WORKFLOW_PRODUCTION]: ["DopplerHQ/cli-action"],
      [WORKFLOW_RELEASE]: ["actions/create-github-app-token", "changesets/action"],
    };
    for (const path of workflowPaths()) {
      const workflow = loadYaml(path);
      const thirdParty: string[] = [];
      for (const job of Object.values(asRecord(dig(workflow, "jobs"), "jobs"))) {
        if (dig(job, "permissions", "id-token") !== "write") {
          continue;
        }
        for (const step of stepsOf(job)) {
          const uses = usesOfStep(step);
          if (
            uses === undefined ||
            uses.startsWith("./") ||
            uses.startsWith("webpresso/github-actions/") ||
            uses.startsWith("actions/checkout@")
          ) {
            continue;
          }
          thirdParty.push(uses.slice(0, uses.indexOf("@")));
        }
      }
      expect(thirdParty.sort(), path).toStrictEqual([...(allowed[path] ?? [])].sort());
    }
  });

  it("the security scanners run in a scan job the wp job requires to succeed", () => {
    const jobs = asRecord(dig(loadYaml(WORKFLOW_SECURITY), "jobs"), "jobs");
    expect(Object.keys(jobs).sort()).toStrictEqual(["scan", "security"]);
    const scan = jobs["scan"];
    expect(dig(scan, "permissions")).toStrictEqual({ contents: "read" });
    expect(
      stepsOf(scan)
        .map((step) => usesOfStep(step))
        .filter((value) => value !== undefined),
    ).toStrictEqual([
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e",
      "google/osv-scanner-action/osv-scanner-action@6e4298ebc4db23e847df9b2e2de2939d6f066c67",
    ]);
    const scannerResolve = stepsOf(scan).find(
      (step) => step["name"] === "Resolve baked security scanners",
    );
    expect(dig(scannerResolve, "env", "GITLEAKS_VERSION")).toBe("8.30.1");
    expect(dig(scannerResolve, "env", "TRUFFLEHOG_VERSION")).toBe("3.100.1");
    expect(stepScript(scannerResolve)).toInclude("${WP_BAKED_TOOLS_ROOT:-/opt/hostedtoolcache}");

    // A failed scan must fail the `security` check, not skip it: a skipped
    // required check passes branch protection.
    const security = jobs["security"];
    expect(dig(security, "name")).toBe("security");
    expect(dig(security, "needs")).toBe("scan");
    expect(dig(security, "if")).toBe("${{ !cancelled() }}");
    const [guard] = stepsOf(security);
    expect(dig(guard, "if")).toBe("${{ needs.scan.result != 'success' }}");
    expect(dig(guard, "env", "SCAN_RESULT")).toBe("${{ needs.scan.result }}");
    expect(stepScript(guard)).toInclude("exit 1");
  });

  it("the security scan guard fails for every scan result but success", () => {
    const [guard] = stepsOf(asRecord(dig(loadYaml(WORKFLOW_SECURITY), "jobs"), "jobs")["security"]);
    const script = stepScript(guard);
    for (const result of ["failure", "cancelled", "skipped"]) {
      let status = 0;
      let output = "";
      try {
        execFileSync("bash", ["-c", script], {
          env: { PATH: "/usr/bin:/bin", SCAN_RESULT: result },
          stdio: "pipe",
        });
      } catch (error) {
        const failure = error as { status: number; stdout: Buffer };
        status = failure.status;
        output = failure.stdout.toString();
      }
      expect(status, result).toBe(1);
      expect(output, result).toInclude(
        `::error::The scan job (Gitleaks and OSV Scanner) ended '${result}'`,
      );
    }
  });

  // Break-glass routing depends on whether the wp job binds an environment:
  // GitHub resolves a secret from the job's environment before the value a
  // caller passed, and a job that calls a reusable workflow cannot declare
  // `environment:` itself. The README and each workflow's comment must say
  // which route applies, so they are tied here to the job structure.
  it("break-glass routing in the README and comments matches each wp job's environment", () => {
    const readme = readRepoFile(README_PATH);
    const bullet = (marker: string): string => {
      const line = readme.split("\n").find((text) => text.includes(marker));
      if (!line) throw new Error(`Missing README entry: ${marker}`);
      return line;
    };
    const environmentBullet = bullet("environment secret named `WP_ENTITLEMENT`");
    const repositoryBullet = bullet("short-lived repository secret");
    expect(environmentBullet).toInclude("forces break-glass on every run");
    expect(repositoryBullet).toInclude("cannot declare one");
    expect(repositoryBullet).toInclude("wp_entitlement: ${{ secrets.WP_ENTITLEMENT }}");
    expect(readme).toInclude("pass the secret explicitly rather than through `secrets: inherit`");

    for (const path of SETUP_WP_WORKFLOWS) {
      const wpJobs = Object.values(asRecord(dig(loadYaml(path), "jobs"), "jobs")).filter((job) =>
        stepsOf(job).some((step) => {
          const uses = usesOfStep(step);
          return uses !== undefined && isSetupWpUses(uses);
        }),
      );
      expect(wpJobs.length, path).toBe(1);
      const bindsEnvironment = dig(wpJobs[0], "environment") !== undefined;
      const file = `\`${path.split("/").pop()}\``;
      expect(environmentBullet.includes(file), `${path} in the environment bullet`).toBe(
        bindsEnvironment,
      );
      expect(repositoryBullet.includes(file), `${path} in the repository-secret bullet`).toBe(
        !bindsEnvironment,
      );
      const source = readRepoFile(path);
      expect(source.includes("WP_ENTITLEMENT in that environment"), path).toBe(bindsEnvironment);
      expect(source.includes("an environment secret never reaches it"), path).toBe(
        !bindsEnvironment,
      );
    }
  });

  it("the README documents the caller surface and the migration at the new pin", () => {
    const readme = readRepoFile(README_PATH);
    expect(readme).toInclude(`\`${WP_VERSION_INPUT}\``);
    expect(readme).toInclude(`\`${WP_ENTITLEMENT_SECRET}\``);
    expect(readme).toInclude(`defaults to \`${setupWpVersionDefault()}\``);
    expect(readme).toInclude("refuses the run at startup");
    expect(readme).toInclude("`secrets: inherit`");
    // Moving the pin moves the installed wp even for a caller that sets
    // nothing, and the default itself moves before its release is deleted.
    expect(readme).toInclude(
      "moving the pin changes the installed wp even when a caller sets nothing",
    );
    expect(readme).toInclude(`the \`${setupWpVersionDefault()}\` default is temporary`);
    expect(readme).toInclude("before the deletion");
  });

  it("the release and security jobs grant id-token: write for wp sign-in", () => {
    expect(dig(loadYaml(WORKFLOW_RELEASE), "jobs", "release", "permissions", "id-token")).toBe(
      "write",
    );
    expect(dig(loadYaml(WORKFLOW_SECURITY), "jobs", "security", "permissions", "id-token")).toBe(
      "write",
    );
  });
});

describe("repo-wide pin and prose contracts", () => {
  it("all workflow and action uses are full SHA pins", () => {
    for (const path of workflowAndActionPaths()) {
      for (const value of allUses(loadYaml(path))) {
        if (value.startsWith("./")) {
          continue;
        }
        expect(value, `expected full SHA pin for ${value} in ${path}`).toMatch(FULL_SHA_USES_RE);
      }
    }
  });

  it("the README describes the sink-scoped secret contract", () => {
    const readme = readRepoFile(README_PATH);
    expect(readme).toInclude("repo-owned secret profiles");
    expect(readme).toInclude("ci_secret_provider_token");
    expect(readme).toInclude("secret_sink");
    expect(readme).toInclude("github_environment");
    expect(readme).toInclude("rollback_command");
    expect(readme).toInclude("full commit SHA");
    expect(readme).toInclude("does not self-resolve a version");
    expect(readme).toInclude("must not add `@webpresso/agent-kit`");
    expect(readme).toInclude("workspace catalogs");
    expect(readme).toInclude("`run-install: false`");
    expect(readme).not.toInclude("cli-global-packages");
  });

  // webpresso-ci.yml was removed: an org-wide code search found zero `uses:`
  // consumers (the one repo that wanted its pattern hand-rolled it locally),
  // and an unused reusable workflow is a maintained pin surface that pays for
  // nothing. This asserts the removal instead of leaving a silent hole, since
  // the file was also the suite's canonical pin anchor.
  it("the unconsumed shared CI workflow stays removed", () => {
    expect(workflowPaths().map((path) => path.split("/").pop())).not.toContain("webpresso-ci.yml");
    expect(readRepoFile(README_PATH)).not.toInclude("webpresso-ci.yml");
  });

  it("the shared security workflow uses pinned scanners and the shared toolchain", () => {
    const workflow = loadYaml(WORKFLOW_SECURITY);
    const inputs = workflowCallInputs(workflow);
    expect(dig(inputs, "install_command", "type")).toBe("string");
    expect(dig(inputs, "security_command", "type")).toBe("string");
    expect(stepUses(WORKFLOW_SECURITY)).toContain(
      "gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e",
    );
    expect(stepUses(WORKFLOW_SECURITY)).toContain(
      "google/osv-scanner-action/osv-scanner-action@6e4298ebc4db23e847df9b2e2de2939d6f066c67",
    );
    expect(stepUses(WORKFLOW_SECURITY)).toContain(SETUP_TOOLCHAIN_USES);
  });
});

describe("toolchain exceptions", () => {
  // The gate that makes every other test in this file binding. Without an
  // executor the suite is documentation: a broken contract merges green because
  // nothing ran it. Pin the trigger and the invocation so the gate cannot be
  // silently narrowed or gutted.
  it("self-test.yml gates the contract suite on every pull request", () => {
    expect(
      Bun.file(WORKFLOW_SELF_TEST).size,
      `expected ${WORKFLOW_SELF_TEST} to exist`,
    ).toBeGreaterThan(0);
    const workflow = loadYaml(WORKFLOW_SELF_TEST);
    const on = onSection(workflow);
    expect(Object.keys(on), "contract suite must gate every pull request").toContain(
      "pull_request",
    );
    expect(dig(on, "push", "branches"), "main must stay proven after merge").toStrictEqual([
      "main",
    ]);

    expect(dig(workflow, "permissions", "contents")).toBe("read");
    expect(
      dig(workflow, "permissions", "pull-requests"),
      "read-only gate needs no write scope",
    ).toBe(undefined);

    const job = dig(workflow, "jobs", "contract-tests");
    const commands = stepsOf(job)
      .map((step) => step["run"])
      .filter((value): value is string => typeof value === "string");
    expect(commands).toContain("bun test");
    expect(commands).toContain("go -C test/forgejo test -mod=readonly -count=1 ./...");

    // Deliberately excluded from the shared-toolchain invariant above: this
    // gate runs the repo's own contract suite and is never called by a
    // consumer, so it does not install the shared toolchain. The remote setup-wp pin
    // appears in the one job that proves it resolves, and nowhere else.
    expect(allUses(workflow)).not.toContain(SETUP_TOOLCHAIN_USES);
    for (const [name, otherJob] of Object.entries(asRecord(dig(workflow, "jobs"), "jobs"))) {
      if (name !== SETUP_WP_REMOTE_PIN_JOB) {
        expect(allUses(otherJob), name).not.toContain(SETUP_WP_USES);
      }
    }
  });

  // The sign-in step's branches are proven against a stub wp in
  // setup-wp-auth.test.ts. This job proves the one branch a stub cannot: the
  // in-repo action installs a real published pre-login release with auth auto
  // and NO id-token, and leaves the job signed out and unchanged.
  it("self-test.yml proves the setup-wp live install and skip path without an id-token", () => {
    const workflow = loadYaml(WORKFLOW_SELF_TEST);
    expect(dig(workflow, "permissions", "id-token")).toBe(undefined);

    const job = dig(workflow, "jobs", "setup-wp-live-skip");
    expect(dig(job, "needs")).toBe("contract-tests");
    expect(dig(job, "permissions")).toStrictEqual({ contents: "read" });

    const steps = stepsOf(job);
    const checkout = steps.find((step) => usesOfStep(step)?.startsWith("actions/checkout@"));
    expect(dig(checkout, "with", "persist-credentials")).toBe(false);
    const setup = steps.find((step) => step["uses"] === "./.github/actions/setup-wp");
    if (!setup) throw new Error("The job must run the in-repo action");
    expect(digString(setup, "with", "version")).toBe(setupWpVersionDefault());
    expect(digString(setup, "with", "auth")).toBe("none");
    expect(dig(setup, "with", "entitlement")).toBe(undefined);

    const assertion = steps
      .slice(steps.indexOf(setup) + 1)
      .map((step) => digString(step, "run"))
      .join("\n");
    expect(assertion).toInclude("command -v wp");
    expect(assertion).toInclude("WP_INSTALL_DIR");
    expect(assertion).toInclude("WEBPRESSO_HOME");
  });

  // Reachability and live install at the pinned setup-wp SHA without an id-token.
  it("self-test.yml resolves the reusable workflows' setup-wp pin at the default release", () => {
    const workflow = loadYaml(WORKFLOW_SELF_TEST);
    const job = dig(workflow, "jobs", SETUP_WP_REMOTE_PIN_JOB);
    expect(dig(job, "needs")).toBe("contract-tests");
    expect(dig(job, "permissions")).toStrictEqual({ contents: "read" });

    const steps = stepsOf(job);
    expect(
      steps.some((step) => usesOfStep(step)?.startsWith("actions/checkout@")),
      "the remote form needs no checkout",
    ).toBe(false);
    const setup = steps.find((step) => step["uses"] === SETUP_WP_USES);
    if (!setup) throw new Error("Missing the reusable workflows' exact setup-wp pin");
    expect(digString(setup, "with", "version")).toBe(setupWpVersionDefault());
    expect(digString(setup, "with", "auth")).toBe("none");
    expect(dig(setup, "with", "entitlement")).toBe(undefined);

    const assertion = steps
      .slice(steps.indexOf(setup) + 1)
      .map((step) => digString(step, "run"))
      .join("\n");
    expect(assertion).toInclude("command -v wp");
    expect(assertion).toInclude("WP_INSTALL_DIR");
    expect(assertion).toInclude("${RUNNER_TEMP}/webpresso/auth/entitlement.jwt");
  });

  it("self-test.yml qualifies manifest/catalog resolution and a fresh-runner setup-wp cache hit", () => {
    const workflow = loadYaml(WORKFLOW_SELF_TEST);
    const jobs = asRecord(dig(workflow, "jobs"), "self-test jobs");
    const fallback = asRecord(jobs["setup-vp-fallback"], "setup-vp-fallback job");
    const resolution = asRecord(jobs["setup-vp-resolution"], "setup-vp-resolution job");
    const seed = asRecord(jobs["setup-wp-cache-seed"], "setup-wp-cache-seed job");
    const hit = asRecord(jobs["setup-wp-cache-hit"], "setup-wp-cache-hit job");

    expect(dig(fallback, "needs")).toBe("contract-tests");
    expect(dig(fallback, "outputs", "version")).toBe("${{ steps.version.outputs.version }}");
    const fallbackSteps = stepsOf(fallback);
    const fallbackToolchain = fallbackSteps.find(
      (step) => usesOfStep(step) === "./.github/actions/setup-webpresso-toolchain",
    );
    expect(dig(fallbackToolchain, "with", "package-manager-cache")).toBe(false);
    expect(
      digString(
        fallbackSteps.find((step) => step["id"] === "version"),
        "run",
      ),
    ).toContain("vp --version");

    expect(dig(resolution, "needs")).toBe("setup-vp-fallback");
    expect(dig(resolution, "strategy", "matrix", "include")).toStrictEqual([
      { fixture: "manifest-range", expected_version: "0.1.0" },
      { fixture: "named-catalog", expected_version: "0.1.1" },
    ]);
    const resolutionSteps = stepsOf(resolution);
    const toolchain = resolutionSteps.find((step) => step["id"] === "toolchain");
    expect(usesOfStep(toolchain ?? {})).toBe("./.github/actions/setup-webpresso-toolchain");
    expect(dig(toolchain, "with", "package-manager-cache")).toBe(false);

    const actionSteps = stepsOf(dig(loadYaml(ACTION_TOOLCHAIN), "runs"));
    const setupVp = actionSteps.find(
      (step) =>
        usesOfStep(step) === "voidzero-dev/setup-vp@49c3e4e92c52e7f8392712a9267bbe71c5ab30e5",
    );
    expect(dig(setupVp, "with", "run-install")).toBe(false);
    expect(dig(setupVp, "with", "version")).toBe(undefined);
    expect(dig(setupVp, "with", "working-directory")).toBe(undefined);

    expect(dig(seed, "needs")).toBe("contract-tests");
    expect(dig(hit, "needs")).toBe("setup-wp-cache-seed");
    expect(dig(seed, "env", "WP_VERSION")).toBe(setupWpVersionDefault());
    expect(dig(hit, "env", "WP_VERSION")).toBe(setupWpVersionDefault());

    const seedSteps = stepsOf(seed);
    const hitSteps = stepsOf(hit);
    const cacheConfig =
      'echo "RUNNER_TOOL_CACHE=${RUNNER_TEMP}/setup-wp-tool-cache" >> "${GITHUB_ENV}"';
    expect(
      seedSteps.find((step) => step["name"] === "Configure writable runner cache")?.["run"],
    ).toBe(cacheConfig);
    expect(
      hitSteps.find((step) => step["name"] === "Configure writable runner cache")?.["run"],
    ).toBe(cacheConfig);
    expect(extractUses(seedSteps)).toContain("./.github/actions/setup-wp");
    expect(extractUses(seedSteps)).toContain(
      "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
    );
    expect(extractUses(hitSteps)).toContain("./.github/actions/setup-wp");
    expect(extractUses(hitSteps)).toContain(
      "actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093",
    );

    const hitSetup = hitSteps.find((step) => usesOfStep(step) === "./.github/actions/setup-wp");
    expect(dig(hitSetup, "with", "version")).toBe("${{ env.WP_VERSION }}");
    expect(dig(hitSetup, "with", "release-repo")).toBe("webpresso/does-not-exist");

    const resolutionVerify = resolutionSteps.find(
      (step) => step["name"] === "Assert setup-vp resolution outcome",
    );
    expect(dig(resolutionVerify, "env", "FALLBACK_VERSION")).toBe(
      "${{ needs.setup-vp-fallback.outputs.version }}",
    );
    expect(digString(resolutionVerify, "run")).toContain(
      '"${EXPECTED_VERSION}" == "${FALLBACK_VERSION}"',
    );

    const seedVerify = seedSteps.find(
      (step) => step["name"] === "Verify reseed and archive the exact cache subtree",
    );
    const hitVerify = hitSteps.find((step) => step["name"] === "Verify the fresh runner cache hit");
    const partial = seedSteps.find((step) => step["name"] === "Create a partial cache entry");
    const upload = seedSteps.find(
      (step) =>
        usesOfStep(step) === "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
    );
    expect(digString(partial, "run")).toContain("WP_PARTIAL_CACHE_POISON");
    expect(digString(seedVerify, "run")).toContain("WP_PARTIAL_CACHE_POISON");
    expect(dig(upload, "with", "retention-days")).toBe(1);
    expect(digString(seedVerify, "run")).toContain('"${expected}" --help >/dev/null');
    expect(digString(hitVerify, "run")).toContain('"${expected}" --help >/dev/null');
    expect(digString(hitVerify, "run")).toContain(
      '"${WP_INSTALL_DIR}" != "$(dirname "${expected}")"',
    );
    expect(digString(hitVerify, "run")).toContain('"$(command -v wp)" != "${expected}"');
  });
});

describe("changesets-release App token and merge-queue hold", () => {
  it("declares optional backwards-compatible App token and merge queue inputs and secrets", () => {
    const workflow = loadYaml(WORKFLOW_RELEASE);
    const inputs = workflowCallInputs(workflow);
    const secrets = workflowCallSecrets(workflow);

    expect(dig(inputs, "install_command", "required")).toBe(true);
    expect(dig(inputs, "version_command", "default")).toBe("bun run version");
    expect(dig(inputs, "publish_command", "default")).toBe("bun run release:publish");
    expect(dig(inputs, "require_checks", "default")).toBe("");
    expect(dig(inputs, "github_app_id")).toStrictEqual({
      description:
        "Optional GitHub App client ID (or app ID) for minting an installation token so Version Packages PRs trigger CI; requires secrets.github_app_private_key",
      required: false,
      default: "",
      type: "string",
    });
    expect(dig(inputs, "merge_queue_url")).toStrictEqual({
      description:
        "Optional Webpresso Merge Queue base URL used to hold Version Packages head updates while a release PR is queued",
      required: false,
      default: "",
      type: "string",
    });
    expect(dig(secrets, "github_app_private_key")).toStrictEqual({ required: false });
    expect(dig(secrets, "merge_queue_token")).toStrictEqual({ required: false });
  });

  it("validates partial GitHub App credentials fail-fast before checkout and mints a pinned App token", () => {
    const workflow = loadYaml(WORKFLOW_RELEASE);
    const steps = stepsOf(dig(workflow, "jobs", "release"));

    const validateIndex = steps.findIndex((step) => step["id"] === "app_creds");
    const appTokenIndex = steps.findIndex((step) => step["id"] === "app_token");
    const checkoutIndex = steps.findIndex((step) =>
      (usesOfStep(step) ?? "").startsWith("actions/checkout@"),
    );

    expect(validateIndex).toBeGreaterThan(0);
    expect(appTokenIndex).toBeGreaterThan(validateIndex);
    expect(checkoutIndex).toBeGreaterThan(appTokenIndex);

    for (const step of steps) {
      const cond = typeof step["if"] === "string" ? step["if"] : "";
      expect(cond).not.toInclude("secrets.");
    }

    const validateStep = steps[validateIndex] as YamlRecord;
    expect(validateStep["if"]).toBe(undefined);
    expect(dig(validateStep, "env")).toStrictEqual({
      APP_ID: "${{ inputs.github_app_id }}",
      APP_PRIVATE_KEY: "${{ secrets.github_app_private_key }}",
      MERGE_QUEUE_TOKEN: "${{ secrets.merge_queue_token }}",
    });

    const validateRun = stepScript(validateStep);
    let validateStatus = 0;
    let validateStdout = "";
    const outDir = makeTempDir("app-creds-");
    const outFile = join(outDir, "github-output");
    writeFileSync(outFile, "");
    try {
      execFileSync("bash", ["-c", validateRun], {
        env: {
          PATH: "/usr/bin:/bin",
          APP_ID: "123",
          APP_PRIVATE_KEY: "",
          MERGE_QUEUE_TOKEN: "",
          GITHUB_OUTPUT: outFile,
        },
        stdio: "pipe",
      });
    } catch (error) {
      const failure = error as { status: number; stdout: Buffer };
      validateStatus = failure.status;
      validateStdout = failure.stdout.toString();
    }
    expect(validateStatus).toBe(1);
    expect(validateStdout).toInclude("::error::");

    execFileSync("bash", ["-c", validateRun], {
      env: {
        PATH: "/usr/bin:/bin",
        APP_ID: "",
        APP_PRIVATE_KEY: "",
        MERGE_QUEUE_TOKEN: "",
        GITHUB_OUTPUT: outFile,
      },
      stdio: "pipe",
    });
    expect(readRepoFile(outFile)).toBe("has_app_creds=false\nallow_oidc_session=true\n");

    writeFileSync(outFile, "");
    execFileSync("bash", ["-c", validateRun], {
      env: {
        PATH: "/usr/bin:/bin",
        APP_ID: "",
        APP_PRIVATE_KEY: "",
        MERGE_QUEUE_TOKEN: "mq-tok",
        GITHUB_OUTPUT: outFile,
      },
      stdio: "pipe",
    });
    expect(readRepoFile(outFile)).toBe("has_app_creds=false\nallow_oidc_session=false\n");

    writeFileSync(outFile, "");
    execFileSync("bash", ["-c", validateRun], {
      env: {
        PATH: "/usr/bin:/bin",
        APP_ID: "123",
        APP_PRIVATE_KEY: "pem",
        MERGE_QUEUE_TOKEN: "",
        GITHUB_OUTPUT: outFile,
      },
      stdio: "pipe",
    });
    expect(readRepoFile(outFile)).toBe("has_app_creds=true\nallow_oidc_session=false\n");

    const appTokenStep = steps[appTokenIndex] as YamlRecord;
    expect(usesOfStep(appTokenStep)).toBe(
      "actions/create-github-app-token@bcd2ba49218906704ab6c1aa796996da409d3eb1",
    );
    expect(digString(appTokenStep, "if")).toBe(
      "${{ steps.app_creds.outputs.has_app_creds == 'true' }}",
    );
    expect(appTokenStep["continue-on-error"]).toBe(undefined);
    expect(dig(appTokenStep, "with", "client-id")).toBe("${{ inputs.github_app_id }}");
    expect(dig(appTokenStep, "with", "private-key")).toBe("${{ secrets.github_app_private_key }}");
  });

  it("wires the effective token to actions/checkout and changesets/action with OIDC and backwards-compatible fallback", () => {
    const workflow = loadYaml(WORKFLOW_RELEASE);
    const expectedTokenExpr =
      "${{ steps.app_token.outputs.token || steps.oidc_session.outputs.app_token || secrets.GITHUB_TOKEN }}";
    const checkout = allSteps(workflow).find((step) =>
      (usesOfStep(step) ?? "").startsWith("actions/checkout@"),
    );
    expect(dig(checkout, "with", "token")).toBe(expectedTokenExpr);

    const changesets = findStepById(workflow, "changesets");
    expect(dig(changesets, "env", "GITHUB_TOKEN")).toBe(expectedTokenExpr);
    expect(dig(changesets, "env", "NODE_AUTH_TOKEN")).toBe(expectedTokenExpr);
    expect(dig(changesets, "with", "commitMode")).toBe(
      "${{ (steps.app_token.outputs.token != '' || steps.oidc_session.outputs.app_token != '') && 'github-api' || 'git-cli' }}",
    );
    expect(dig(changesets, "with", "setupGitUser")).toBe(
      "${{ steps.app_token.outputs.token == '' && steps.oidc_session.outputs.app_token == '' }}",
    );
  });

  it("binds version-pr-hold via env vars, gates changesets/action, and keeps publish_result safe when skipped", () => {
    const workflow = loadYaml(WORKFLOW_RELEASE);
    const steps = stepsOf(dig(workflow, "jobs", "release"));
    const oidcIndex = steps.findIndex((step) => step["id"] === "oidc_session");
    const holdIndex = steps.findIndex((step) => step["id"] === "version_hold");
    const changesetsIndex = steps.findIndex((step) => step["id"] === "changesets");
    const publishResultIndex = steps.findIndex((step) => step["id"] === "publish_result");
    const oidcReleaseIndex = steps.findIndex((step) => step["id"] === "oidc_release_hold");

    expect(oidcIndex).toBeGreaterThan(-1);
    expect(holdIndex).toBeGreaterThan(oidcIndex);
    expect(changesetsIndex).toBeGreaterThan(holdIndex);
    expect(publishResultIndex).toBeGreaterThan(changesetsIndex);
    expect(oidcReleaseIndex).toBeGreaterThan(publishResultIndex);

    const oidcStep = steps[oidcIndex] as YamlRecord;
    expect(digString(oidcStep, "if")).toBe(
      "${{ steps.app_creds.outputs.allow_oidc_session == 'true' }}",
    );
    expect(digString(oidcStep, "run")).not.toInclude("${{");

    const holdStep = steps[holdIndex] as YamlRecord;
    expect(holdStep["name"]).toBe("version-pr-hold");
    expect(digString(holdStep, "if")).toBe("${{ steps.oidc_session.outputs.ran != 'true' }}");
    expect(dig(holdStep, "env")).toStrictEqual({
      MERGE_QUEUE_URL: "${{ inputs.merge_queue_url }}",
      MERGE_QUEUE_TOKEN: "${{ secrets.merge_queue_token }}",
      GITHUB_REPOSITORY_ID: "${{ github.repository_id }}",
      GITHUB_SHA: "${{ github.sha }}",
    });

    const holdRun = stepScript(holdStep);
    expect(holdRun).not.toInclude("${{");

    const programs = extractHeredocs(readRepoFile(WORKFLOW_RELEASE));
    expect(programs.length).toBe(3);
    for (const prog of programs) {
      const syntax = jsSyntaxCheck(prog.body);
      expect(syntax.status, syntax.stderr).toBe(0);
      if (prog.opener.includes("${JS_CMD}")) {
        const nodeRes = nodeSyntaxCheck(prog.body);
        expect(nodeRes.status, nodeRes.stderr).toBe(0);
      }
    }
    const oidcScript = programs[0]?.body ?? "";
    const holdScript = programs[1]?.body ?? "";
    const releaseScript = programs[2]?.body ?? "";
    expect(oidcScript).toInclude("OIDC_ATTEMPT_TIMEOUT_MS = 10000");
    expect(oidcScript).toInclude("AbortSignal.timeout(OIDC_ATTEMPT_TIMEOUT_MS)");
    expect(holdScript).toInclude("AbortSignal.timeout(5000)");
    expect(releaseScript).toInclude("AbortSignal.timeout(5000)");

    const changesetsStep = steps[changesetsIndex] as YamlRecord;
    expect(digString(changesetsStep, "if")).toBe(
      "${{ steps.oidc_session.outputs.hold != 'true' && steps.version_hold.outputs.hold != 'true' }}",
    );

    const botGitStep = findStepById(workflow, "oidc_git_identity");
    expect(digString(botGitStep, "if")).toBe(
      "${{ steps.oidc_session.outputs.app_slug != '' && steps.oidc_session.outputs.bot_user_id != '' && steps.oidc_session.outputs.hold != 'true' && steps.version_hold.outputs.hold != 'true' }}",
    );

    const oidcReleaseStep = steps[oidcReleaseIndex] as YamlRecord;
    expect(digString(oidcReleaseStep, "if")).toBe(
      "${{ always() && steps.oidc_session.outputs.hold_release_token != '' }}",
    );

    const publishResultStep = steps[publishResultIndex] as YamlRecord;
    expect(publishResultStep["if"]).toBe(undefined);
    expect(digString(publishResultStep, "run")).toInclude("published=false");
    expect(digString(publishResultStep, "run")).toInclude("should_deploy=false");
  });

  const runInlineOidcScript = (
    scriptBody: string,
    preloadSource: string,
    envOverrides: Record<string, string>,
    expectFail = false,
  ): { stdout: string; stderr: string; output: string } => {
    const directory = makeTempDir("oidc-session-");
    const scriptPath = join(directory, "script.cjs");
    const preloadPath = join(directory, "mock.cjs");
    const outputPath = join(directory, "github-output");
    writeFileSync(scriptPath, scriptBody);
    writeFileSync(preloadPath, preloadSource);
    writeFileSync(outputPath, "");

    try {
      const stdout = execFileSync(BUN_BIN, ["--preload", preloadPath, scriptPath], {
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_OUTPUT: outputPath,
          MERGE_QUEUE_URL: "",
          ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.test/id?sig=1",
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: "req-tok-1",
          ...envOverrides,
        },
      });
      if (expectFail) throw new Error("Expected script to fail");
      return { stdout, stderr: "", output: readRepoFile(outputPath) };
    } catch (err: unknown) {
      if (!expectFail) throw err;
      const execErr = err as { status?: number; stdout?: string; stderr?: string };
      expect(execErr.status).not.toBe(0);
      return {
        stdout: execErr.stdout ?? "",
        stderr: execErr.stderr ?? "",
        output: readRepoFile(outputPath),
      };
    }
  };

  it("executes oidc_session and oidc_release_hold scripts across success, fallback, fail-closed, masking, and cleanup paths", () => {
    const programs = extractHeredocs(readRepoFile(WORKFLOW_RELEASE));
    expect(programs.length).toBe(3);
    const oidcScript = programs[0]?.body ?? "";
    const releaseScript = programs[2]?.body ?? "";
    const runInline = runInlineOidcScript;

    // 1. Missing OIDC env -> ran=false without fetch
    const noOidc = runInline(
      oidcScript,
      'global.fetch = async () => { throw new Error("fetch must not run without OIDC env"); };',
      { ACTIONS_ID_TOKEN_REQUEST_URL: "", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "" },
    );
    expect(noOidc.output).toContain("ran=false\n");

    // 2. Success with custom normalized https:// URL, origin-derived audience, masking of all tokens
    const okRes = runInline(
      oidcScript,
      [
        "global.fetch = async (url, options = {}) => {",
        '  if (url === "https://token.actions.test/id?sig=1&audience=https%3A%2F%2Fcustom-mq.example.com") {',
        '    if (options.headers?.Authorization !== "Bearer req-tok-1") throw new Error("bad req token");',
        '    return { ok: true, status: 200, json: async () => ({ value: "oidc-jwt-secret" }) };',
        "  }",
        '  if (url === "https://custom-mq.example.com/path/api/v1/oidc/release-session") {',
        '    if (options.method !== "POST") throw new Error("expected POST");',
        '    if (options.headers?.Authorization !== "Bearer oidc-jwt-secret") throw new Error("bad oidc jwt");',
        '    if (options.headers?.["User-Agent"] !== "webpresso-github-actions/1.0") throw new Error("bad ua");',
        '    return { ok: true, status: 200, json: async () => ({ ok: true, repoId: 42, hold: false, holdReleaseToken: "42.lease-secret", token: "ghs_app_secret", expiresAt: "2026-12-03T00:00:00Z", appSlug: "webpresso-merge-queue", botUserId: 999 }) };',
        "  }",
        "  throw new Error(`unexpected URL: ${url}`);",
        "};",
      ].join("\n"),
      { MERGE_QUEUE_URL: "https://custom-mq.example.com/path//" },
    );
    expect(okRes.stdout).toContain("::add-mask::oidc-jwt-secret\n");
    expect(okRes.stdout).toContain("::add-mask::ghs_app_secret\n");
    expect(okRes.stdout).toContain("::add-mask::42.lease-secret\n");
    expect(okRes.output).toContain("ran=true\n");
    expect(okRes.output).toContain("app_token=ghs_app_secret\n");
    expect(okRes.output).toContain("hold_release_token=42.lease-secret\n");
    expect(okRes.output).toContain("app_slug=webpresso-merge-queue\n");
    expect(okRes.output).toContain("bot_user_id=999\n");

    // 2b. Hold active response (hold: true, token: '') succeeds without failing on empty token
    const heldRes = runInline(
      oidcScript,
      [
        "global.fetch = async (url) => {",
        '  if (url.startsWith("https://token.actions.test/")) {',
        '    return { ok: true, status: 200, json: async () => ({ value: "oidc-jwt-held" }) };',
        "  }",
        '  return { ok: true, status: 200, json: async () => ({ ok: true, repoId: 42, hold: true, holdReleaseToken: "", token: "", expiresAt: "", appSlug: "webpresso-merge-queue", botUserId: 0 }) };',
        "};",
      ].join("\n"),
      {},
    );
    expect(heldRes.stdout).not.toContain("::add-mask::\n");
    expect(heldRes.output).toContain("ran=true\n");
    expect(heldRes.output).toContain("hold=true\n");
    expect(heldRes.output).toContain("app_token=\n");

    // 3. Default URL 404 unregistered_repository -> falls back cleanly (ran=false)
    const fallback404 = runInline(
      oidcScript,
      [
        "global.fetch = async (url) => {",
        '  if (url.startsWith("https://token.actions.test/")) {',
        '    if (!url.includes("audience=https%3A%2F%2Fmerge-queue.webpresso.ai")) throw new Error("wrong default audience");',
        '    return { ok: true, status: 200, json: async () => ({ value: "oidc-jwt-2" }) };',
        "  }",
        '  return { ok: false, status: 404, json: async () => ({ error: "unregistered_repository" }) };',
        "};",
      ].join("\n"),
      {},
    );
    expect(fallback404.output).toContain("ran=false\n");

    // 5. always() release hold script: idempotent on 404/409, warning-only on 500
    const relOk = runInline(
      releaseScript,
      [
        "global.fetch = async (url, options = {}) => {",
        '  if (url !== "https://merge-queue.webpresso.ai/api/v1/oidc/release-session/release") throw new Error(url);',
        '  if (options.headers?.Authorization !== "Bearer 42.lease-secret" || options.headers?.["User-Agent"] !== "webpresso-github-actions/1.0") throw new Error("bad headers");',
        "  return { ok: false, status: 409, json: async () => ({ ok: true }) };",
        "};",
      ].join("\n"),
      { REPO_ID: "42", HOLD_RELEASE_TOKEN: "42.lease-secret" },
    );
    expect(relOk.stdout).not.toContain("42.lease-secret");
    const rel500 = runInline(
      releaseScript,
      "global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });",
      { REPO_ID: "42", HOLD_RELEASE_TOKEN: "42.lease-secret" },
    );
    expect(rel500.stdout).toContain("::warning::");
  }, 15_000);

  it("executes oidc_session retry, immediate 4xx failure, and 3-attempt exhaustion paths", () => {
    const programs = extractHeredocs(readRepoFile(WORKFLOW_RELEASE));
    expect(programs.length).toBe(3);
    const oidcScript = programs[0]?.body ?? "";

    // 4. Non-retryable 4xx fails immediately without retry; persistent 500 exhausts 3 attempts with sanitized error code
    const err403 = runInlineOidcScript(
      oidcScript,
      [
        "let brokerCalls = 0;",
        "global.fetch = async (url) => {",
        '  if (url.startsWith("https://token.actions.test/")) return { ok: true, status: 200, json: async () => ({ value: "oidc-jwt-403" }) };',
        "  brokerCalls += 1;",
        '  if (brokerCalls > 1) throw new Error("should not retry HTTP 403");',
        '  return { ok: false, status: 403, json: async () => ({ error: "forbidden" }) };',
        "};",
      ].join("\n"),
      {},
      true,
    );
    expect(err403.stderr).toContain("failed with HTTP 403 (forbidden).");
    expect(err403.stderr).not.toContain("oidc-jwt-403");

    const err500 = runInlineOidcScript(
      oidcScript,
      [
        "let brokerCalls = 0;",
        "global.fetch = async (url) => {",
        '  if (url.startsWith("https://token.actions.test/")) return { ok: true, status: 200, json: async () => ({ value: "oidc-jwt-3" }) };',
        "  brokerCalls += 1;",
        '  if (brokerCalls > 3) throw new Error("exceeded 3 attempts on HTTP 500");',
        '  return { ok: false, status: 500, json: async () => ({ error: "internal with spaces; unsafe" }) };',
        "};",
      ].join("\n"),
      { OIDC_RETRY_DELAY_MS: "0" },
      true,
    );
    expect(err500.stderr).toContain("failed with HTTP 500.");
    expect(err500.stderr).not.toContain("unsafe");
    expect(err500.stderr).not.toContain("oidc-jwt-3");

    // 4b. Transient HTTP 502 retries with a FRESH OIDC JWT (both masked) and succeeds
    const retryOk = runInlineOidcScript(
      oidcScript,
      [
        "let mintCalls = 0;",
        "let brokerCalls = 0;",
        "global.fetch = async (url, options = {}) => {",
        '  if (url.startsWith("https://token.actions.test/")) {',
        "    mintCalls += 1;",
        "    return { ok: true, status: 200, json: async () => ({ value: `oidc-jwt-retry-${mintCalls}` }) };",
        "  }",
        "  brokerCalls += 1;",
        "  if (brokerCalls === 1) {",
        '    if (options.headers?.Authorization !== "Bearer oidc-jwt-retry-1") throw new Error("expected first jwt");',
        '    return { ok: false, status: 502, json: async () => ({ error: "github_bot_lookup_failed" }) };',
        "  }",
        '  if (options.headers?.Authorization !== "Bearer oidc-jwt-retry-2") throw new Error("expected fresh second jwt");',
        '  return { ok: true, status: 200, json: async () => ({ ok: true, repoId: 42, hold: false, holdReleaseToken: "42.lease-retry", token: "ghs_retry_ok", expiresAt: "2026-12-03T00:00:00Z", appSlug: "webpresso-merge-queue", botUserId: 999 }) };',
        "};",
      ].join("\n"),
      { OIDC_RETRY_DELAY_MS: "0" },
    );
    expect(retryOk.stdout).toContain("::add-mask::oidc-jwt-retry-1\n");
    expect(retryOk.stdout).toContain("::add-mask::oidc-jwt-retry-2\n");
    expect(retryOk.stdout).toContain(
      "::warning::Webpresso Merge Queue OIDC release-session failed (HTTP 502) on attempt 1/3",
    );
    expect(retryOk.output).toContain("ran=true\n");
    expect(retryOk.output).toContain("app_token=ghs_retry_ok\n");

    // 4c. Persistent HTTP 502 fails closed after 3 attempts with sanitized error code and zero token leakage
    const retryFail = runInlineOidcScript(
      oidcScript,
      [
        "let mintCalls = 0;",
        "let brokerCalls = 0;",
        "global.fetch = async (url) => {",
        '  if (url.startsWith("https://token.actions.test/")) {',
        "    mintCalls += 1;",
        "    return { ok: true, status: 200, json: async () => ({ value: `oidc-jwt-fail-${mintCalls}` }) };",
        "  }",
        "  brokerCalls += 1;",
        '  if (brokerCalls > 3) throw new Error("exceeded 3 attempts");',
        '  return { ok: false, status: 502, json: async () => ({ error: "github_bot_lookup_failed" }) };',
        "};",
      ].join("\n"),
      { OIDC_RETRY_DELAY_MS: "0" },
      true,
    );
    expect(retryFail.stdout).toContain("::add-mask::oidc-jwt-fail-1\n");
    expect(retryFail.stdout).toContain("::add-mask::oidc-jwt-fail-2\n");
    expect(retryFail.stdout).toContain("::add-mask::oidc-jwt-fail-3\n");
    expect(retryFail.stderr).toContain("failed with HTTP 502 (github_bot_lookup_failed).");
    expect(retryFail.stderr).not.toContain("oidc-jwt-fail");

    runInlineOidcScript(
      oidcScript,
      "global.fetch = async () => { throw new Error('should not fetch http'); };",
      { MERGE_QUEUE_URL: "http://insecure.example.com" },
      true,
    );
  }, 15_000);

  it("executes version-pr-hold script across hold, proceed, empty URL, and fail-open cases", () => {
    const programs = extractHeredocs(readRepoFile(WORKFLOW_RELEASE));
    expect(programs.length).toBe(3);
    const holdScript = programs[1]?.body ?? "";

    const runHoldScript = (
      preloadSource: string,
      envOverrides: Record<string, string>,
    ): { stdout: string; output: string } => {
      const directory = makeTempDir("version-pr-hold-");
      const scriptPath = join(directory, "hold.cjs");
      const preloadPath = join(directory, "mock-fetch.cjs");
      const outputPath = join(directory, "github-output");
      writeFileSync(scriptPath, holdScript);
      writeFileSync(preloadPath, preloadSource);
      writeFileSync(outputPath, "");

      const stdout = execFileSync(BUN_BIN, ["--preload", preloadPath, scriptPath], {
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_OUTPUT: outputPath,
          GITHUB_REPOSITORY_ID: "123456",
          GITHUB_SHA: "main-sha-1",
          MERGE_QUEUE_URL: "https://mq.example.test",
          MERGE_QUEUE_TOKEN: "mq-secret-token",
          ...envOverrides,
        },
      });
      return { stdout, output: readRepoFile(outputPath) };
    };

    // 1. Empty URL -> hold=false without network call
    const emptyRes = runHoldScript(
      'global.fetch = async () => { throw new Error("fetch must not be called when URL is empty"); };\n',
      { MERGE_QUEUE_URL: "" },
    );
    expect(emptyRes.output).toBe("hold=false\n");

    // 2. Active hold for a different queued PR head SHA -> hold=true, auth header + timeout signal checked, secrets not echoed
    const holdRes = runHoldScript(
      [
        "global.fetch = async (url, options = {}) => {",
        '  if (url !== "https://mq.example.test/api/v1/repos/123456/status") {',
        "    throw new Error(`unexpected URL: ${url}`);",
        "  }",
        '  if (options.method !== "GET" || options.headers?.Authorization !== "Bearer mq-secret-token") {',
        '    throw new Error("unexpected method or Authorization header");',
        "  }",
        "  if (!(options.signal instanceof AbortSignal)) {",
        '    throw new Error("expected AbortSignal timeout");',
        "  }",
        "  return {",
        "    ok: true,",
        "    status: 200,",
        '    json: async () => ({ releaseHoldActive: true, queuedReleasePr: { headSha: "pr-head-sha" } }),',
        "  };",
        "};",
        "",
      ].join("\n"),
      { MERGE_QUEUE_URL: "https://mq.example.test/" },
    );
    expect(holdRes.output).toBe("hold=true\n");
    expect(holdRes.stdout).not.toInclude("mq.example.test");
    expect(holdRes.stdout).not.toInclude("mq-secret-token");

    // 3. Active hold when queuedReleasePr.headSha === GITHUB_SHA -> hold=false (proceed to publish)
    const sameShaRes = runHoldScript(
      [
        "global.fetch = async () => ({",
        "  ok: true,",
        "  status: 200,",
        '  json: async () => ({ releaseHoldActive: true, queuedReleasePr: { headSha: "main-sha-1" } }),',
        "});",
        "",
      ].join("\n"),
      {},
    );
    expect(sameShaRes.output).toBe("hold=false\n");

    // 4. Idle / no queuedReleasePr -> hold=false
    const nullPrRes = runHoldScript(
      "global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ releaseHoldActive: true, queuedReleasePr: null }) });\n",
      {},
    );
    expect(nullPrRes.output).toBe("hold=false\n");

    const inactiveHoldRes = runHoldScript(
      'global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ releaseHoldActive: false, queuedReleasePr: { headSha: "pr-head-sha" } }) });\n',
      {},
    );
    expect(inactiveHoldRes.output).toBe("hold=false\n");

    // 5. Fail-open cases: HTTP 500, network error, timeout, invalid JSON
    const httpErrorRes = runHoldScript(
      "global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });\n",
      {},
    );
    expect(httpErrorRes.output).toBe("hold=false\n");
    expect(httpErrorRes.stdout).not.toInclude("mq.example.test");
    expect(httpErrorRes.stdout).not.toInclude("mq-secret-token");

    const networkErrorRes = runHoldScript(
      'global.fetch = async () => { throw new TypeError("fetch failed"); };\n',
      {},
    );
    expect(networkErrorRes.output).toBe("hold=false\n");

    const timeoutErrorRes = runHoldScript(
      'global.fetch = async () => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };\n',
      {},
    );
    expect(timeoutErrorRes.output).toBe("hold=false\n");

    const invalidJsonRes = runHoldScript(
      'global.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token"); } });\n',
      {},
    );
    expect(invalidJsonRes.output).toBe("hold=false\n");
  }, 15_000);
});

describe("setup-webpresso-toolchain in-cluster cache probe & preview verify guard", () => {
  it("probes WP_CI_CACHE fail-open and activates registry proxy only on healthy response", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    const runs = asRecord(action["runs"], "setup-webpresso-toolchain runs");
    const steps = Array.isArray(runs["steps"]) ? runs["steps"] : [];
    const probeStep = steps.find(
      (step) =>
        typeof step === "object" &&
        step !== null &&
        (step as Record<string, unknown>)["name"] === "Probe in-cluster CI cache",
    ) as Record<string, unknown> | undefined;
    const probeScript = stepScript(probeStep);

    const runProbe = (env: Record<string, string>, mockBinSetup = "") => {
      const dir = makeTempDir("gha-ci-cache-probe-");
      const envFile = join(dir, "github_env");
      writeFileSync(envFile, "", "utf8");
      const binDir = join(dir, "bin");
      execFileSync("mkdir", ["-p", binDir]);
      if (mockBinSetup) {
        writeFileSync(join(binDir, "curl"), mockBinSetup, { mode: 0o755 });
      }
      const res = execFileSync("bash", ["-c", probeScript], {
        env: {
          PATH: `${binDir}:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
          GITHUB_ENV: envFile,
          ...env,
        },
        encoding: "utf8",
      });
      const envOut = execFileSync("cat", [envFile], { encoding: "utf8" });
      return { stdout: res, githubEnv: envOut };
    };

    // Unset WP_CI_CACHE -> fail-open no-op
    const unset = runProbe({ WP_CI_CACHE: "" });
    expect(unset.githubEnv).toBe("");
    expect(unset.stdout).toInclude("No in-cluster CI cache offered");

    // Non-.svc URL -> warning, ignored
    const bogus = runProbe({ WP_CI_CACHE: "https://evil.example.com" });
    expect(bogus.githubEnv).toBe("");
    expect(bogus.stdout).toInclude("ignoring it");

    // Failing curl -> warning, fail-open
    const down = runProbe(
      { WP_CI_CACHE: "http://ci-cache.ci-cache.svc:3128" },
      "#!/usr/bin/env bash\nexit 22\n",
    );
    expect(down.githubEnv).toBe("");
    expect(down.stdout).toInclude("not ready");

    // Healthy curl -> exports BUN_CONFIG_REGISTRY and WP_CI_CACHE_ACTIVE=true only.
    const ok = runProbe(
      { WP_CI_CACHE: "http://ci-cache.ci-cache.svc:3128" },
      "#!/usr/bin/env bash\necho ok > /dev/null\n",
    );
    expect(ok.githubEnv).toBe(
      "BUN_CONFIG_REGISTRY=http://ci-cache.ci-cache.svc:3128/npm/\nWP_CI_CACHE_ACTIVE=true\n",
    );
    expect(ok.githubEnv).not.toInclude("npm_config_registry");
    expect(ok.githubEnv).not.toInclude("pnpm_config_");
  });

  it("configures the Bun install cache and reports whether it started empty", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    expect(dig(action, "outputs", "store_started_empty", "value")).toBe(
      "${{ steps.bun_cache.outputs.store_started_empty }}",
    );
    const runs = asRecord(action["runs"], "setup-webpresso-toolchain runs");
    const steps = Array.isArray(runs["steps"]) ? runs["steps"] : [];
    const cacheStep = steps.find(
      (step) =>
        typeof step === "object" &&
        step !== null &&
        (step as Record<string, unknown>)["name"] === "Configure Bun install cache",
    ) as Record<string, unknown> | undefined;
    expect(cacheStep?.["id"]).toBe("bun_cache");
    const cacheScript = stepScript(cacheStep);
    expect(cacheScript).toInclude("/home/runner/_work/_bun-cache");
    expect(cacheScript).toInclude("WP_CI_BUN_CACHE_DIR");
    expect(cacheScript).toInclude("BUN_INSTALL_CACHE_DIR");

    const runCache = (env: Record<string, string>) => {
      const dir = makeTempDir("gha-bun-cache-");
      const envFile = join(dir, "github_env");
      const outFile = join(dir, "github_output");
      writeFileSync(envFile, "", "utf8");
      writeFileSync(outFile, "", "utf8");
      const stdout = execFileSync("bash", ["-c", cacheScript], {
        env: {
          PATH: process.env["PATH"] ?? "/usr/bin:/bin",
          GITHUB_ENV: envFile,
          GITHUB_OUTPUT: outFile,
          ...env,
        },
        encoding: "utf8",
      });
      const githubEnv = execFileSync("cat", [envFile], { encoding: "utf8" });
      const githubOutput = execFileSync("cat", [outFile], { encoding: "utf8" });
      return { dir, stdout, githubEnv, githubOutput };
    };

    // Parent does not exist -> nothing exported, cache started empty.
    const missingParent = runCache({
      WP_CI_BUN_CACHE_DIR: "/nonexistent-work-dir-for-test/_bun-cache",
      BUN_INSTALL_CACHE_DIR: "",
    });
    expect(missingParent.githubEnv).toBe("");
    expect(missingParent.githubOutput).toBe("store_started_empty=true\n");

    const writableBase = makeTempDir("gha-bun-work-");
    const writableCache = join(writableBase, "_bun-cache");
    const configuredEmpty = runCache({
      WP_CI_BUN_CACHE_DIR: writableCache,
      BUN_INSTALL_CACHE_DIR: "",
    });
    expect(configuredEmpty.githubOutput).toBe("store_started_empty=true\n");
    expect(configuredEmpty.githubEnv).toBe(`BUN_INSTALL_CACHE_DIR=${writableCache}\n`);
    expect(configuredEmpty.stdout).toInclude(`Bun install cache configured at ${writableCache}`);

    // Pre-populated cache -> store_started_empty=false, cache dir still exported.
    execFileSync("mkdir", ["-p", writableCache]);
    writeFileSync(join(writableCache, "warm-entry"), "warm", "utf8");
    const configuredWarm = runCache({
      WP_CI_BUN_CACHE_DIR: writableCache,
      BUN_INSTALL_CACHE_DIR: "",
    });
    expect(configuredWarm.githubOutput).toBe("store_started_empty=false\n");
    expect(configuredWarm.githubEnv).toBe(`BUN_INSTALL_CACHE_DIR=${writableCache}\n`);

    // Pre-set BUN_INSTALL_CACHE_DIR is respected: check_dir follows it and
    // nothing is exported over the caller's choice.
    const alreadySet = runCache({
      WP_CI_BUN_CACHE_DIR: writableCache,
      BUN_INSTALL_CACHE_DIR: join(writableBase, "caller-chosen-cache"),
    });
    expect(alreadySet.githubEnv).toBe("");
    expect(alreadySet.githubOutput).toBe("store_started_empty=true\n");

    // Parent exists but is not writable -> nothing exported.
    const unwritableBase = makeTempDir("gha-bun-nowrite-");
    execFileSync("chmod", ["0555", unwritableBase]);
    try {
      const unwritable = runCache({
        WP_CI_BUN_CACHE_DIR: join(unwritableBase, "_bun-cache"),
        BUN_INSTALL_CACHE_DIR: "",
      });
      expect(unwritable.githubEnv).toBe("");
      expect(unwritable.githubOutput).toBe("store_started_empty=true\n");
    } finally {
      execFileSync("chmod", ["0755", unwritableBase]);
    }

    // Bun has no integrity/offline exports in either state.
    expect(configuredEmpty.githubEnv).not.toInclude("verify_store_integrity");
    expect(configuredWarm.githubEnv).not.toInclude("prefer_offline");
  });

  it("resolves baked Node.js and Bun by exact requested version and appends GITHUB_PATH on a hit", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    const steps = stepsOf(dig(action, "runs"));

    const makeStub = (tool: string, versionOutput: string): string => {
      const dir = makeTempDir(`gha-stub-${tool}-`);
      const binDir = join(dir, "bin");
      execFileSync("mkdir", ["-p", binDir]);
      writeFileSync(
        join(binDir, tool),
        `#!/usr/bin/env bash\nprintf '%s\\n' "${versionOutput}"\n`,
        {
          mode: 0o755,
        },
      );
      return binDir;
    };

    const runResolve = (
      stepId: string,
      options: {
        stubBin: string;
        env: Record<string, string>;
        firstOnPath?: boolean;
        cwd?: string;
      },
    ) => {
      const step = steps.find((candidate) => candidate["id"] === stepId);
      const script = stepScript(step);
      const dir = makeTempDir(`gha-resolve-${stepId}-`);
      const pathFile = join(dir, "github_path");
      const outFile = join(dir, "github_output");
      writeFileSync(pathFile, "", "utf8");
      writeFileSync(outFile, "", "utf8");
      const pathValue = options.firstOnPath
        ? `${options.stubBin}:/usr/bin:/bin`
        : `/usr/bin:/bin:${options.stubBin}`;
      const stdout = execFileSync("bash", ["-c", script], {
        cwd: options.cwd ?? dir,
        env: {
          PATH: pathValue,
          GITHUB_PATH: pathFile,
          GITHUB_OUTPUT: outFile,
          RUNNER_TOOL_CACHE: join(dir, "tool-cache"),
          BUN_INSTALL: join(dir, "bun-install"),
          ...options.env,
        },
        encoding: "utf8",
      });
      return {
        stdout,
        githubPath: readRepoFile(pathFile),
        githubOutput: readRepoFile(outFile),
      };
    };

    // Non-default requested Node.js version drives the match (not the default).
    const nodeBin = makeStub("node", "v99.1.2");
    const nodeHit = runResolve("resolve_node", {
      stubBin: nodeBin,
      env: { REQUESTED_NODE_VERSION: "99.1.2" },
    });
    expect(nodeHit.githubOutput).toBe("found=true\n");
    expect(nodeHit.githubPath).toBe(`${nodeBin}\n`);

    // Already first on PATH -> found, but nothing appended.
    const nodeFirst = runResolve("resolve_node", {
      stubBin: nodeBin,
      env: { REQUESTED_NODE_VERSION: "99.1.2" },
      firstOnPath: true,
    });
    expect(nodeFirst.githubOutput).toBe("found=true\n");
    expect(nodeFirst.githubPath).toBe("");

    // Version mismatch -> not found, so the pinned setup-node step runs.
    const nodeMiss = runResolve("resolve_node", {
      stubBin: nodeBin,
      env: { REQUESTED_NODE_VERSION: "26.13.0" },
    });
    expect(nodeMiss.githubOutput).toBe("found=false\n");
    expect(nodeMiss.githubPath).toBe("");
    const setupNode = steps.find(
      (step) => usesOfStep(step) === "actions/setup-node@820762786026740c76f36085b0efc47a31fe5020",
    );
    expect(digString(setupNode, "if")).toInclude("steps.resolve_node.outputs.found != 'true'");

    // Non-default requested Bun version drives the match.
    const bunBin = makeStub("bun", "9.9.9");
    const bunHit = runResolve("resolve_bun", {
      stubBin: bunBin,
      env: { REQUESTED_BUN_VERSION: "9.9.9" },
    });
    expect(bunHit.githubOutput).toBe("found=true\n");
    expect(bunHit.githubPath).toBe(`${bunBin}\n`);

    const bunMiss = runResolve("resolve_bun", {
      stubBin: bunBin,
      env: { REQUESTED_BUN_VERSION: "1.4.4" },
    });
    expect(bunMiss.githubOutput).toBe("found=false\n");
    expect(bunMiss.githubPath).toBe("");
    const setupBun = steps.find(
      (step) => usesOfStep(step) === "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6",
    );
    expect(digString(setupBun, "if")).toInclude("steps.resolve_bun.outputs.found != 'true'");
  });

  it("resolves baked Vite+ only on an exact manifest match and asserts range satisfaction after setup-vp", () => {
    const action = loadYaml(ACTION_TOOLCHAIN);
    const steps = stepsOf(dig(action, "runs"));
    const resolveStep = steps.find((candidate) => candidate["id"] === "resolve_vp");
    const assertStep = steps.find((candidate) => candidate["id"] === "assert_vp");
    const resolveScript = stepScript(resolveStep);
    const assertScript = stepScript(assertStep);

    const makeStubVp = (versionOutput: string): string => {
      const dir = makeTempDir("gha-stub-vp-");
      const binDir = join(dir, "bin");
      execFileSync("mkdir", ["-p", binDir]);
      writeFileSync(
        join(binDir, "vp"),
        `#!/usr/bin/env bash\nprintf '%s\\n' "${versionOutput}"\n`,
        {
          mode: 0o755,
        },
      );
      return binDir;
    };

    const runResolveVp = (manifestSpec: string, stubBin: string, bunfigToml?: string) => {
      const dir = makeTempDir("gha-resolve-vp-");
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ private: true, devDependencies: { "vite-plus": manifestSpec } }),
        "utf8",
      );
      if (bunfigToml !== undefined) {
        writeFileSync(join(dir, "bunfig.toml"), bunfigToml, "utf8");
      }
      const pathFile = join(dir, "github_path");
      const outFile = join(dir, "github_output");
      writeFileSync(pathFile, "", "utf8");
      writeFileSync(outFile, "", "utf8");
      execFileSync("bash", ["-c", resolveScript], {
        cwd: dir,
        env: {
          PATH: `/usr/bin:/bin:${stubBin}:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
          GITHUB_PATH: pathFile,
          GITHUB_OUTPUT: outFile,
        },
        encoding: "utf8",
      });
      return { githubPath: readRepoFile(pathFile), githubOutput: readRepoFile(outFile) };
    };

    const exactHit = runResolveVp("0.1.0", makeStubVp("vp v0.1.0"));
    expect(exactHit.githubOutput).toInclude("found=true\n");
    expect(exactHit.githubOutput).toInclude("kind=exact\n");
    expect(exactHit.githubOutput).toInclude("requirement=0.1.0\n");
    expect(exactHit.githubPath.split("\n").filter(Boolean)).toHaveLength(1);

    const exactMiss = runResolveVp("0.1.0", makeStubVp("vp v0.2.0"));
    expect(exactMiss.githubOutput).toInclude("found=false\n");
    expect(exactMiss.githubPath).toBe("");

    // A range is left for setup-vp to resolve; the assert step then proves
    // the resolved version satisfies it.
    const range = runResolveVp("^0.1.0", makeStubVp("vp v0.1.5"));
    expect(range.githubOutput).toInclude("found=false\n");
    expect(range.githubOutput).toInclude("kind=range\n");

    // Named catalog resolution honors the exact catalog section and leaves missing catalogs unknown.
    const bunfig = '[catalogs.vp]\nvite-plus = "0.1.1"\n';
    const namedHit = runResolveVp("catalog:vp", makeStubVp("vp v0.1.1"), bunfig);
    expect(namedHit.githubOutput).toInclude("found=true\n");
    expect(namedHit.githubOutput).toInclude("kind=exact\n");
    expect(namedHit.githubOutput).toInclude("requirement=0.1.1\n");

    const missingCatalog = runResolveVp("catalog:missing", makeStubVp("vp v1.11.0"), bunfig);
    expect(missingCatalog.githubOutput).toInclude("found=false\n");
    expect(missingCatalog.githubOutput).toInclude("kind=unknown\n");

    const runAssert = (stubBin: string, kind: string, requirement: string): number => {
      try {
        execFileSync("bash", ["-c", assertScript], {
          env: {
            PATH: `/usr/bin:/bin:${stubBin}:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
            VP_REQUIREMENT_KIND: kind,
            VP_REQUIREMENT: requirement,
          },
          encoding: "utf8",
          stdio: "pipe",
        });
        return 0;
      } catch (error) {
        return (error as { status?: number }).status ?? 1;
      }
    };
    expect(runAssert(makeStubVp("vp v0.1.5"), "range", "^0.1.0")).toBe(0);
    expect(runAssert(makeStubVp("vp v0.9.0"), "range", "^0.1.0")).not.toBe(0);
    expect(runAssert(makeStubVp("vp v0.1.0"), "exact", "0.1.0")).toBe(0);
    expect(runAssert(makeStubVp("vp v0.1.1"), "exact", "0.1.0")).not.toBe(0);

    const setupVp = steps.find(
      (step) =>
        usesOfStep(step) === "voidzero-dev/setup-vp@49c3e4e92c52e7f8392712a9267bbe71c5ab30e5",
    );
    expect(digString(setupVp, "if")).toInclude("steps.resolve_vp.outputs.found != 'true'");
  });

  it("every reusable workflow installs caller dependencies through the Bun registry fallback", () => {
    for (const path of SETUP_WP_WORKFLOWS) {
      const contents = readRepoFile(path);
      expect(contents, path).toInclude("BUN_CONFIG_REGISTRY=https://registry.npmjs.org/");
      expect(contents, path).not.toInclude("pnpm_config_");
      expect(contents, path).not.toInclude("WP_CI_PNPM_STORE_DIR");
    }
  });

  it("skips caller verify step in cloudflare-preview.yml when mode is destroy", () => {
    const workflow = loadYaml(WORKFLOW_PREVIEW);
    const verifyStep = findStepById(workflow, "verify");
    expect(digString(verifyStep, "if")).toBe(
      "${{ inputs.verify_command != '' && inputs.mode != 'destroy' }}",
    );
  });

  it("disables git credential persistence on every actions/checkout across all workflows", () => {
    for (const path of workflowPaths()) {
      const workflow = loadYaml(path);
      const checkouts = allSteps(workflow).filter((step) =>
        (usesOfStep(step) ?? "").startsWith("actions/checkout@"),
      );
      for (const checkout of checkouts) {
        expect(dig(checkout, "with", "persist-credentials")).toBe(false);
      }
    }
  });

  it("never interpolates step outputs directly inside run scripts across workflows", () => {
    for (const path of workflowPaths()) {
      const workflow = loadYaml(path);
      for (const step of allSteps(workflow)) {
        const run = step["run"];
        if (typeof run !== "string") continue;
        expect(run).not.toMatch(/\$\{\{\s*steps\.[^}]+\}\}/u);
      }
    }
  });

  it("exposes node_version and bun_version defaults matching baked runner images across reusable workflows", () => {
    for (const path of SETUP_WP_WORKFLOWS) {
      const workflow = loadYaml(path);
      const inputs = workflowCallInputs(workflow);
      expect(dig(inputs, "node_version", "type"), path).toBe("string");
      expect(dig(inputs, "node_version", "required"), path).toBe(false);
      expect(dig(inputs, "node_version", "default"), path).toBe("26.13.0");
      expect(dig(inputs, "bun_version", "type"), path).toBe("string");
      expect(dig(inputs, "bun_version", "required"), path).toBe(false);
      expect(dig(inputs, "bun_version", "default"), path).toBe("1.4.4");

      const toolchainStep = allSteps(workflow).find((step) =>
        isToolchainUses(usesOfStep(step) ?? ""),
      );
      expect(dig(toolchainStep, "with", "node-version"), path).toBe("${{ inputs.node_version }}");
      expect(dig(toolchainStep, "with", "bun-version"), path).toBe("${{ inputs.bun_version }}");
    }
  });

  it("configures zizmor to allow first-party major tags while hash-pinning external actions", () => {
    const zizmorConfig = loadYaml(join(REPO_ROOT, ".github", "zizmor.yml"));
    const policies = asRecord(
      dig(zizmorConfig, "rules", "unpinned-uses", "config", "policies"),
      "zizmor policies",
    );
    expect(policies).toStrictEqual({
      "webpresso/github-actions/*": "ref-pin",
      "*": "hash-pin",
    });
  });

  it("maintains the v1 and v2 floating major tags safely via update-major-tag.yml and self-test.yml", () => {
    const updateWorkflow = loadYaml(WORKFLOW_UPDATE_MAJOR_TAG);
    const on = onSection(updateWorkflow);
    expect(on["workflow_run"]).toBe(undefined);
    expect(dig(on, "push", "tags")).toStrictEqual(["v1.*.*", "v2.*.*"]);
    expect(dig(on, "workflow_dispatch", "inputs", "major_tag", "default")).toBe("v2");
    expect(dig(updateWorkflow, "permissions")).toStrictEqual({ contents: "read" });

    const job = dig(updateWorkflow, "jobs", "update-major-tag");
    expect(dig(job, "permissions")).toStrictEqual({ contents: "write" });
    const updateRun = stepsOf(job)
      .map((s) => s["run"])
      .filter((r): r is string => typeof r === "string")
      .join("\n");
    expect(updateRun).toInclude("git merge-base --is-ancestor");
    expect(updateRun).toInclude("refs/tags/${major_tag}");
    expect(updateRun).toInclude("/api/v1");

    const selfTest = loadYaml(WORKFLOW_SELF_TEST);
    const selfTestJobs = asRecord(dig(selfTest, "jobs"), "self-test jobs");
    const gateJobs = Object.keys(selfTestJobs).filter((name) => name !== "update-v2-tag");
    const postGreen = selfTestJobs["update-v2-tag"];
    expect(dig(postGreen, "needs")).toStrictEqual(gateJobs);
    expect(dig(postGreen, "if")).toBe(
      "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' }}",
    );
    expect(dig(postGreen, "permissions")).toStrictEqual({ contents: "write" });
    const postGreenRun = stepsOf(postGreen)
      .map((s) => s["run"])
      .filter((r): r is string => typeof r === "string")
      .join("\n");
    expect(postGreenRun).toInclude("git merge-base --is-ancestor");
    expect(postGreenRun).toInclude("refs/tags/v2");
    expect(postGreenRun).toInclude("/api/v1");
  });
});
