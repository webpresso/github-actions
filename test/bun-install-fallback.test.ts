import { describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACTION_BUN_INSTALL,
  asRecord,
  dig,
  digString,
  loadYaml,
  makeTempDir,
  stepsOf,
} from "./helpers.ts";

function installActionScript(): string {
  const action = loadYaml(ACTION_BUN_INSTALL);
  const steps = stepsOf(dig(action, "runs"));
  expect(steps.length).toBe(1);
  const run = steps[0]?.["run"];
  if (typeof run !== "string") {
    throw new Error("expected run script in .github/actions/bun-install/action.yml");
  }
  return run;
}

async function runFallbackScript(
  script: string,
  options: {
    readonly command: string;
    readonly ciCacheActive?: string;
    readonly registry?: string;
    readonly workingDirectory?: string;
    readonly extraPath?: string;
  },
) {
  const dir = makeTempDir("bun-install-fallback-");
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
    env["BUN_CONFIG_REGISTRY"] = options.registry;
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

describe("bun-install CI cache fallback contract", () => {
  it("declares valid composite inputs in .github/actions/bun-install/action.yml", () => {
    const action = loadYaml(ACTION_BUN_INSTALL);
    expect(dig(action, "runs", "using")).toBe("composite");
    const inputs = asRecord(dig(action, "inputs"), "bun-install inputs");
    expect(digString(inputs["command"], "default")).toBe("bun install --frozen-lockfile");
    expect(digString(inputs["working-directory"], "default")).toBe(".");
  });

  it("retries once against registry.npmjs.org with WP_CI_CACHE_ACTIVE unset when CI cache fails mid-install", async () => {
    const dir = makeTempDir("stub-bun-registry-");
    const logFile = join(dir, "calls.log");
    const stubRegistry = "http://127.0.0.1:3128/npm/";

    const binDir = join(dir, "bin");
    mkdirSync(binDir, { recursive: true });
    const stubBun = join(binDir, "bun");
    writeFileSync(
      stubBun,
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        `printf 'registry=%s|cache_active=%s|npm_registry=%s|pnpm_registry=%s\\n' "\${BUN_CONFIG_REGISTRY:-}" "\${WP_CI_CACHE_ACTIVE:-<unset>}" "\${npm_config_registry:-<unset>}" "\${pnpm_config_registry:-<unset>}" >> "${logFile}"`,
        'if [[ "${BUN_CONFIG_REGISTRY:-}" == "https://registry.npmjs.org/" ]]; then',
        "  exit 0",
        "fi",
        "echo \"stub registry unavailable\" >&2",
        "exit 7",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    chmodSync(stubBun, 0o755);

    writeFileSync(logFile, "", "utf8");
    const res = await runFallbackScript(installActionScript(), {
      command: `${stubBun} install --frozen-lockfile`,
      ciCacheActive: "true",
      registry: stubRegistry,
      extraPath: binDir,
    });

    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
    expect(res.stdout).toInclude("::warning::");
    expect(res.stdout).toInclude("https://registry.npmjs.org/");
    expect(res.githubEnv).toBe(
      "WP_CI_CACHE_ACTIVE=\nBUN_CONFIG_REGISTRY=https://registry.npmjs.org/\n",
    );
    expect(res.githubEnv).not.toInclude("npm_config_registry");
    expect(res.githubEnv).not.toInclude("pnpm_config_");

    const calls = readFileSync(logFile, "utf8").trim().split("\n");
    expect(calls).toStrictEqual([
      `registry=${stubRegistry}|cache_active=true|npm_registry=<unset>|pnpm_registry=<unset>`,
      "registry=https://registry.npmjs.org/|cache_active=<unset>|npm_registry=<unset>|pnpm_registry=<unset>",
    ]);
  });

  it("fails terminally if the fallback install also fails, and never retries when WP_CI_CACHE_ACTIVE is not true", async () => {
    const dir = makeTempDir("bun-install-terminal-");
    const logFile = join(dir, "attempts.log");
    const binDir = join(dir, "bin");
    mkdirSync(binDir, { recursive: true });
    const stubBun = join(binDir, "bun");
    writeFileSync(
      stubBun,
      [
        "#!/usr/bin/env bash",
        `printf 'attempt=%s\\n' "\${BUN_CONFIG_REGISTRY:-unset}" >> "${logFile}"`,
        "exit 23",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    chmodSync(stubBun, 0o755);

    // Fallback fails -> exactly 2 attempts and exit with the retry status.
    writeFileSync(logFile, "", "utf8");
    const failedFallback = await runFallbackScript(installActionScript(), {
      command: `${stubBun} install --frozen-lockfile`,
      ciCacheActive: "true",
      registry: "http://ci-cache.ci-cache.svc:3128/npm/",
      extraPath: binDir,
    });
    expect(failedFallback.status).toBe(23);
    expect(readFileSync(logFile, "utf8").trim().split("\n")).toStrictEqual([
      "attempt=http://ci-cache.ci-cache.svc:3128/npm/",
      "attempt=https://registry.npmjs.org/",
    ]);
    expect(failedFallback.githubEnv).toBe(
      "WP_CI_CACHE_ACTIVE=\nBUN_CONFIG_REGISTRY=https://registry.npmjs.org/\n",
    );
    expect(failedFallback.githubEnv).not.toInclude("npm_config_registry");
    expect(failedFallback.githubEnv).not.toInclude("pnpm_config_");

    // WP_CI_CACHE_ACTIVE unset -> 1 attempt only, no fallback, nothing written.
    writeFileSync(logFile, "", "utf8");
    const noCache = await runFallbackScript(installActionScript(), {
      command: `${stubBun} install --frozen-lockfile`,
      extraPath: binDir,
    });
    expect(noCache.status).toBe(23);
    expect(readFileSync(logFile, "utf8").trim().split("\n")).toHaveLength(1);
    expect(noCache.githubEnv).toBe("");

    // WP_CI_CACHE_ACTIVE=false -> 1 attempt only, no fallback, nothing written.
    writeFileSync(logFile, "", "utf8");
    const cacheInactive = await runFallbackScript(installActionScript(), {
      command: `${stubBun} install --frozen-lockfile`,
      ciCacheActive: "false",
      extraPath: binDir,
    });
    expect(cacheInactive.status).toBe(23);
    expect(readFileSync(logFile, "utf8").trim().split("\n")).toHaveLength(1);
    expect(cacheInactive.githubEnv).toBe("");
  });
});
