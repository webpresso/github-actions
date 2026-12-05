import { describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import {
  ACTION_PNPM_INSTALL,
  SETUP_WP_WORKFLOWS,
  allSteps,
  asRecord,
  dig,
  digString,
  loadYaml,
  makeTempDir,
  stepsOf,
} from "./helpers.ts";

function installActionScript(): string {
  const action = loadYaml(ACTION_PNPM_INSTALL);
  const steps = stepsOf(dig(action, "runs"));
  expect(steps.length).toBe(1);
  const run = steps[0]?.["run"];
  if (typeof run !== "string") {
    throw new Error("expected run script in .github/actions/pnpm-install/action.yml");
  }
  return run;
}

function workflowInstallScript(workflowPath: string): string {
  const workflow = loadYaml(workflowPath);
  const step = allSteps(workflow).find(
    (candidate) => candidate["name"] === "Install caller dependencies",
  );
  if (!step) {
    throw new Error(`missing Install caller dependencies step in ${workflowPath}`);
  }
  const run = digString(step, "run");
  if (!run) {
    throw new Error(`missing run script in Install caller dependencies in ${workflowPath}`);
  }
  return run;
}

async function runFallbackScript(
  script: string,
  options: {
    readonly command: string;
    readonly ciCacheActive?: string;
    readonly registry?: string;
    readonly verifyStoreIntegrity?: string;
    readonly workingDirectory?: string;
    readonly extraPath?: string;
  },
) {
  const dir = makeTempDir("pnpm-install-fallback-");
  const githubEnv = join(dir, "github_env");
  const scriptPath = join(dir, "step.sh");
  writeFileSync(githubEnv, "", "utf8");
  writeFileSync(scriptPath, script, "utf8");

  const env: Record<string, string> = {
    PATH: options.extraPath
      ? `${options.extraPath}:${process.env["PATH"] ?? "/usr/bin:/bin"}`
      : (process.env["PATH"] ?? "/usr/bin:/bin"),
    GITHUB_ENV: githubEnv,
    INSTALL_COMMAND: options.command,
    INSTALL_WORKING_DIRECTORY: options.workingDirectory ?? dir,
  };
  if (options.ciCacheActive !== undefined) {
    env["WP_CI_CACHE_ACTIVE"] = options.ciCacheActive;
  }
  if (options.registry !== undefined) {
    env["pnpm_config_registry"] = options.registry;
  }
  if (options.verifyStoreIntegrity !== undefined) {
    env["pnpm_config_verify_store_integrity"] = options.verifyStoreIntegrity;
  }

  const result = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn("bash", [scriptPath], {
        cwd: options.workingDirectory ?? dir,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", reject);
      child.on("close", (code) => {
        resolve({ status: code, stdout, stderr });
      });
    },
  );

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    githubEnv: readFileSync(githubEnv, "utf8"),
  };
}

describe("pnpm-install CI cache fallback contract", () => {
  it("declares valid composite inputs in .github/actions/pnpm-install/action.yml", () => {
    const action = loadYaml(ACTION_PNPM_INSTALL);
    expect(dig(action, "runs", "using")).toBe("composite");
    const inputs = asRecord(dig(action, "inputs"), "pnpm-install inputs");
    expect(digString(inputs["command"], "default")).toBe("pnpm install --frozen-lockfile");
    expect(digString(inputs["working-directory"], "default")).toBe(".");
  });

  it("retries once against registry.npmjs.org with verify_store_integrity=true and WP_CI_CACHE_ACTIVE unset when CI cache fails mid-install", async () => {
    const dir = makeTempDir("stub-npm-registry-");
    const logFile = join(dir, "calls.log");
    const server = createServer((req, res) => {
      if (req.url === "/-/ready?route=npm") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
        return;
      }
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "ci_cache_restarting" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("expected tcp port");
    }
    const stubRegistry = `http://127.0.0.1:${address.port}/npm/`;

    try {
      // Prove the stub passes readiness probe first, then fails package fetch.
      const readyRes = await fetch(`http://127.0.0.1:${address.port}/-/ready?route=npm`);
      expect(readyRes.status).toBe(200);

      const binDir = join(dir, "bin");
      mkdirSync(binDir, { recursive: true });
      const stubPnpm = join(binDir, "pnpm");
      writeFileSync(
        stubPnpm,
        [
          "#!/usr/bin/env bash",
          "set -euo pipefail",
          `printf 'registry=%s|verify=%s|cache_active=%s\\n' "\${pnpm_config_registry:-}" "\${pnpm_config_verify_store_integrity:-}" "\${WP_CI_CACHE_ACTIVE:-<unset>}" >> "${logFile}"`,
          'if [[ "${pnpm_config_registry:-}" == "https://registry.npmjs.org/" ]]; then',
          "  exit 0",
          "fi",
          'curl -fsS "${pnpm_config_registry}is-odd"',
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      chmodSync(stubPnpm, 0o755);

      const targets: readonly [string, string][] = [
        ["pnpm-install action", installActionScript()],
        ...SETUP_WP_WORKFLOWS.map((wf) => [wf, workflowInstallScript(wf)] as const),
      ];

      for (const [label, script] of targets) {
        writeFileSync(logFile, "", "utf8");
        const res = await runFallbackScript(script, {
          command: `${stubPnpm} install --frozen-lockfile`,
          ciCacheActive: "true",
          registry: stubRegistry,
          verifyStoreIntegrity: "false",
          extraPath: binDir,
        });

        expect(res.status, `${label}: ${res.stdout}\n${res.stderr}`).toBe(0);
        expect(res.stdout, label).toInclude("::warning::");
        expect(res.stdout, label).toInclude("https://registry.npmjs.org/");
        expect(res.githubEnv, label).toBe(
          "WP_CI_CACHE_ACTIVE=\npnpm_config_registry=https://registry.npmjs.org/\nnpm_config_registry=https://registry.npmjs.org/\npnpm_config_verify_store_integrity=true\nnpm_config_verify_store_integrity=true\n",
        );

        const calls = readFileSync(logFile, "utf8").trim().split("\n");
        expect(calls, label).toStrictEqual([
          `registry=${stubRegistry}|verify=false|cache_active=true`,
          "registry=https://registry.npmjs.org/|verify=true|cache_active=<unset>",
        ]);
      }
    } finally {
      server.close();
    }
  });

  it("fails terminally if the fallback install also fails, and never retries when WP_CI_CACHE_ACTIVE is not true", async () => {
    const dir = makeTempDir("pnpm-install-terminal-");
    const logFile = join(dir, "attempts.log");
    const binDir = join(dir, "bin");
    mkdirSync(binDir, { recursive: true });
    const stubPnpm = join(binDir, "pnpm");
    writeFileSync(
      stubPnpm,
      [
        "#!/usr/bin/env bash",
        `printf 'attempt=%s\\n' "\${pnpm_config_registry:-unset}" >> "${logFile}"`,
        "exit 23",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    chmodSync(stubPnpm, 0o755);

    const targets: readonly [string, string][] = [
      ["pnpm-install action", installActionScript()],
      ...SETUP_WP_WORKFLOWS.map((wf) => [wf, workflowInstallScript(wf)] as const),
    ];

    for (const [label, script] of targets) {
      // Fallback fails -> exactly 2 attempts and non-zero exit
      writeFileSync(logFile, "", "utf8");
      const failedFallback = await runFallbackScript(script, {
        command: `${stubPnpm} install --frozen-lockfile`,
        ciCacheActive: "true",
        registry: "http://ci-cache.ci-cache.svc:3128/npm/",
        extraPath: binDir,
      });
      expect(failedFallback.status, label).toBe(23);
      expect(readFileSync(logFile, "utf8").trim().split("\n")).toHaveLength(2);

      // WP_CI_CACHE_ACTIVE unset -> 1 attempt only, no fallback
      writeFileSync(logFile, "", "utf8");
      const noCache = await runFallbackScript(script, {
        command: `${stubPnpm} install --frozen-lockfile`,
        extraPath: binDir,
      });
      expect(noCache.status, label).toBe(23);
      expect(readFileSync(logFile, "utf8").trim().split("\n")).toHaveLength(1);
      expect(noCache.githubEnv, label).toBe("");
    }
  });
});
