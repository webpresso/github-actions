import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import {
  FULL_SHA_USES_RE,
  WORKFLOW_SECURITY,
  WORKFLOW_SELF_TEST,
  WORKFLOWS_DIR,
  allSteps,
  allUses,
  asRecord,
  dig,
  digString,
  loadYaml,
  stepsOf,
  workflowCallInputs,
  workflowCallSecrets,
} from "./helpers.ts";

const WORKFLOW_CI = join(WORKFLOWS_DIR, "webpresso-ci.yml");
const WORKFLOW_AUDIT = join(WORKFLOWS_DIR, "webpresso-audit.yml");

const EXPECTED_GITLEAKS_VERSION = "8.30.1";
const EXPECTED_GITLEAKS_SHA256 = "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb";
const EXPECTED_GITLEAKS_URL =
  "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz";

const EXPECTED_ZIZMOR_VERSION = "1.28.0";
const EXPECTED_ZIZMOR_SHA256 = "e87b67160194884e375a46a12c57ccc904f762b53845f254fab7f17d98809c09";
const EXPECTED_ZIZMOR_URL =
  "https://github.com/zizmorcore/zizmor/releases/download/v1.28.0/zizmor-x86_64-unknown-linux-gnu.tar.gz";

const EXPECTED_CHECKOUT_USES = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1";
const EXPECTED_TOOLCHAIN_USES =
  "webpresso/github-actions/.github/actions/setup-webpresso-toolchain@5106d4f5e6f7b844764ff7fbec22b3c628e2776c";
const EXPECTED_SETUP_WP_USES =
  "webpresso/github-actions/.github/actions/setup-wp@c48e281ed82513991eee942a491e07154d544517";
const EXPECTED_OSV_USES =
  "google/osv-scanner-action/osv-scanner-action@6e4298ebc4db23e847df9b2e2de2939d6f066c67";

describe("webpresso-security.yml MIT Gitleaks and Zizmor hardening", () => {
  it("preserves caller inputs, optional wp_entitlement, and adds run_zizmor default true", () => {
    const workflow = loadYaml(WORKFLOW_SECURITY);
    const inputs = workflowCallInputs(workflow);
    expect(dig(inputs, "install_command")).toMatchObject({ type: "string", required: true });
    expect(dig(inputs, "security_command")).toMatchObject({ type: "string", required: true });
    expect(dig(inputs, "runner")).toMatchObject({
      type: "string",
      required: false,
      default: "ubuntu-latest",
    });
    expect(dig(inputs, "node_version")).toMatchObject({
      type: "string",
      required: false,
      default: "26.13.0",
    });
    expect(dig(inputs, "bun_version")).toMatchObject({
      type: "string",
      required: false,
      default: "1.4.4",
    });
    expect(dig(inputs, "wp_version")).toMatchObject({
      type: "string",
      required: false,
      default: "0.0.27",
    });
    expect(dig(inputs, "wp_auth")).toMatchObject({
      type: "string",
      required: false,
      default: "auto",
    });
    expect(dig(inputs, "run_zizmor")).toMatchObject({
      type: "boolean",
      required: false,
      default: true,
    });
    expect(dig(workflowCallSecrets(workflow), "wp_entitlement", "required")).toBe(false);
    expect(dig(workflow, "env", "FORCE_JAVASCRIPT_ACTIONS_TO_NODE24")).toBe("true");
  });

  it("isolates scan without id-token: write, removes gitleaks-action, and pins Gitleaks/Zizmor with fail-closed SHA256 verification", () => {
    const workflow = loadYaml(WORKFLOW_SECURITY);
    const jobs = asRecord(dig(workflow, "jobs"), "jobs");
    const scan = asRecord(jobs["scan"], "jobs.scan");
    const security = asRecord(jobs["security"], "jobs.security");

    expect(dig(scan, "permissions")).toStrictEqual({ contents: "read" });
    expect(dig(scan, "timeout-minutes")).toBe(20);
    expect(dig(security, "timeout-minutes")).toBe(25);
    expect(dig(security, "needs")).toBe("scan");
    expect(dig(security, "if")).toBe("${{ !cancelled() }}");
    expect(dig(security, "permissions")).toStrictEqual({
      contents: "read",
      packages: "read",
      "id-token": "write",
    });

    const scanUses = allUses(scan);
    expect(scanUses).toStrictEqual([EXPECTED_CHECKOUT_USES, EXPECTED_OSV_USES]);
    expect(scanUses.some((ref) => ref.includes("gitleaks/gitleaks-action"))).toBe(false);
    expect(allUses(workflow).some((ref) => ref.includes("gitleaks/gitleaks-action"))).toBe(false);

    const checkout = stepsOf(scan)[0];
    expect(dig(checkout, "with")).toStrictEqual({
      "fetch-depth": 0,
      "persist-credentials": false,
    });

    const installStep = stepsOf(scan).find(
      (step) => digString(step, "name") === "Resolve or install pinned security scanners",
    );
    expect(digString(installStep, "name")).toBe("Resolve or install pinned security scanners");
    expect(dig(installStep, "env", "GITLEAKS_VERSION")).toBe(EXPECTED_GITLEAKS_VERSION);
    expect(dig(installStep, "env", "GITLEAKS_SHA256")).toBe(EXPECTED_GITLEAKS_SHA256);
    expect(dig(installStep, "env", "ZIZMOR_VERSION")).toBe(EXPECTED_ZIZMOR_VERSION);
    expect(dig(installStep, "env", "ZIZMOR_SHA256")).toBe(EXPECTED_ZIZMOR_SHA256);
    expect(dig(installStep, "env", "RUN_ZIZMOR")).toBe("${{ inputs.run_zizmor }}");

    const script = digString(installStep, "run") ?? "";
    expect(script).toInclude('version="$("${bin_dir}/${tool}" --version');
    expect(script).toInclude('[ "${version}" = "${requested}" ]');
    expect(script).toInclude('if [ "${os}" != "Linux" ] || [ "${arch}" != "x86_64" ]; then');
    expect(script).toInclude("exit 1");
    expect(script).toInclude("curl -fsSL --connect-timeout 15 --max-time 120");
    expect(script).toInclude('archive="${RUNNER_TEMP}/${tool}-${requested}.tar.gz"');
    expect(script).toInclude('install_dir="${RUNNER_TEMP}/bin"');
    expect(script).toInclude("sha256sum -c -");
    expect(script).toInclude('printf \'%s\\n\' "${install_dir}" >> "${GITHUB_PATH}"');
    expect(script).toInclude(EXPECTED_GITLEAKS_URL);
    expect(script).toInclude(EXPECTED_ZIZMOR_URL);
    expect(script).toInclude('if [ "${RUN_ZIZMOR}" = "true" ]; then');
    expect(script.indexOf('if [ "${RUN_ZIZMOR}" = "true" ]; then')).toBeLessThan(
      script.indexOf("resolve_baked zizmor"),
    );

    const gitleaksStep = stepsOf(scan).find((step) => digString(step, "name") === "Gitleaks");
    expect(digString(gitleaksStep, "run")).toInclude("gitleaks git -v --redact .");

    const zizmorStep = stepsOf(scan).find((step) => digString(step, "name") === "Zizmor");
    expect(digString(zizmorStep, "if")).toBe("${{ inputs.run_zizmor }}");
    expect(digString(zizmorStep, "run")).toInclude(
      "zizmor --offline --persona=regular --format=github --collect=default -- .",
    );
  });
});

describe("webpresso-ci.yml and webpresso-audit.yml reusable workflow contracts", () => {
  for (const spec of [
    {
      path: WORKFLOW_CI,
      label: "webpresso-ci.yml",
      jobKey: "ci",
      commandInput: "ci_command",
      commandEnv: "CI_COMMAND",
      timeoutDefault: 25,
    },
    {
      path: WORKFLOW_AUDIT,
      label: "webpresso-audit.yml",
      jobKey: "audit",
      commandInput: "audit_command",
      commandEnv: "AUDIT_COMMAND",
      timeoutDefault: 20,
    },
  ]) {
    it(`${spec.label} satisfies workflow_call, least-privilege, pin, and env-indirection contracts`, () => {
      const workflow = loadYaml(spec.path);
      const inputs = workflowCallInputs(workflow);

      expect(dig(inputs, "install_command")).toMatchObject({ type: "string", required: true });
      expect(dig(inputs, spec.commandInput)).toMatchObject({ type: "string", required: true });
      expect(dig(inputs, "runner")).toMatchObject({
        type: "string",
        required: false,
        default: "ubuntu-latest",
      });
      expect(dig(inputs, "node_version")).toMatchObject({
        type: "string",
        required: false,
        default: "26.13.0",
      });
      expect(dig(inputs, "bun_version")).toMatchObject({
        type: "string",
        required: false,
        default: "1.4.4",
      });
      expect(dig(inputs, "wp_version")).toMatchObject({
        type: "string",
        required: false,
        default: "0.0.27",
      });
      expect(dig(inputs, "wp_auth")).toMatchObject({
        type: "string",
        required: false,
        default: "auto",
      });
      expect(dig(inputs, "fetch_depth")).toMatchObject({
        type: "number",
        required: false,
        default: 0,
      });
      expect(dig(inputs, "timeout_minutes")).toMatchObject({
        type: "number",
        required: false,
        default: spec.timeoutDefault,
      });
      expect(dig(workflowCallSecrets(workflow), "wp_entitlement", "required")).toBe(false);
      expect(dig(workflow, "env", "FORCE_JAVASCRIPT_ACTIONS_TO_NODE24")).toBe("true");
      expect(dig(workflow, "permissions")).toBe(undefined);

      const jobs = asRecord(dig(workflow, "jobs"), "jobs");
      expect(Object.keys(jobs)).toStrictEqual([spec.jobKey]);
      const job = asRecord(jobs[spec.jobKey], `jobs.${spec.jobKey}`);
      expect(dig(job, "strategy")).toBe(undefined);
      expect(dig(job, "timeout-minutes")).toBe("${{ inputs.timeout_minutes }}");
      expect(dig(job, "permissions")).toStrictEqual({
        contents: "read",
        packages: "read",
        "id-token": "write",
      });

      const steps = stepsOf(job);
      expect(allUses(job)).toStrictEqual([
        EXPECTED_CHECKOUT_USES,
        EXPECTED_TOOLCHAIN_USES,
        EXPECTED_SETUP_WP_USES,
      ]);
      expect(dig(steps[0], "with")).toStrictEqual({
        "fetch-depth": "${{ inputs.fetch_depth }}",
        "persist-credentials": false,
      });
      expect(dig(steps[2], "with")).toStrictEqual({
        version: "${{ inputs.wp_version }}",
        auth: "${{ inputs.wp_auth }}",
        entitlement: "${{ secrets.wp_entitlement }}",
      });

      const installStep = steps.find(
        (step) => digString(step, "name") === "Install caller dependencies",
      );
      expect(dig(installStep, "env", "INSTALL_COMMAND")).toBe("${{ inputs.install_command }}");
      expect(digString(installStep, "run")).toInclude('WP_CI_CACHE_ACTIVE:-}" == "true"');
      expect(digString(installStep, "run")).toInclude(
        'BUN_CONFIG_REGISTRY="https://registry.npmjs.org/"',
      );
      expect(digString(installStep, "run")).toInclude('"$INSTALL_COMMAND"');

      const commandStep = steps.find(
        (step) => dig(step, "env", spec.commandEnv) === `\${{ inputs.${spec.commandInput} }}`,
      );
      expect(dig(commandStep, "env", spec.commandEnv)).toBe(`\${{ inputs.${spec.commandInput} }}`);
      expect(digString(commandStep, "run")).toInclude(`"$${spec.commandEnv}"`);
    });
  }
});

describe("command indirection and SHA pinning across edited workflows", () => {
  const workflows: ReadonlyArray<readonly [string, string]> = [
    ["webpresso-security.yml", WORKFLOW_SECURITY],
    ["webpresso-ci.yml", WORKFLOW_CI],
    ["webpresso-audit.yml", WORKFLOW_AUDIT],
    ["self-test.yml", WORKFLOW_SELF_TEST],
  ];

  it("never interpolates inputs.* inside run scripts", () => {
    for (const [label, path] of workflows) {
      for (const step of allSteps(loadYaml(path))) {
        const run = digString(step, "run");
        if (run === undefined) continue;
        expect(run, `${label}: ${digString(step, "name") ?? "step"}`).not.toMatch(
          /\$\{\{\s*inputs\.[^}]+\}\}/u,
        );
      }
    }
  });

  it("pins every external uses ref to a full 40-char commit SHA", () => {
    for (const [label, path] of workflows) {
      for (const ref of allUses(loadYaml(path))) {
        if (ref.startsWith("./")) continue;
        expect(ref, `${label}: ${ref}`).toMatch(FULL_SHA_USES_RE);
      }
    }
  });
});
