/**
 * Behavioral contracts for the `setup-wp` composite action.
 *
 * The install script is extracted from the action YAML and executed with
 * `bash` — the same shell the runner uses — so the cache short-circuit and the
 * input validation are proven, not just read. The one path that would need the
 * network (a cache miss) is asserted structurally instead.
 */

import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACTION_SETUP_WP, asRecord, dig, loadYaml, makeTempDir } from "./helpers.ts";

const action = loadYaml(ACTION_SETUP_WP);

const steps = (() => {
  const value = dig(action, "runs", "steps");
  if (!Array.isArray(value)) {
    throw new Error("expected runs.steps in setup-wp/action.yml");
  }
  return value.map((step, index) => asRecord(step, `runs.steps[${index}]`));
})();

function runScript(body: string, env: Readonly<Record<string, string>>) {
  const dir = makeTempDir("setup-wp-script-");
  const scriptPath = join(dir, "step.sh");
  writeFileSync(scriptPath, body);
  const githubPath = join(dir, "github_path");
  const githubEnv = join(dir, "github_env");
  writeFileSync(githubPath, "");
  writeFileSync(githubEnv, "");
  const result = spawnSync("bash", [scriptPath], {
    encoding: "utf8",
    env: {
      PATH: process.env["PATH"] ?? "",
      RUNNER_TEMP: dir,
      GITHUB_PATH: githubPath,
      GITHUB_ENV: githubEnv,
      ...env,
    },
  });
  return {
    dir,
    result,
    githubPath: readFileSync(githubPath, "utf8"),
    githubEnv: readFileSync(githubEnv, "utf8"),
  };
}

function runBody(index: number): string {
  const body = steps[index]?.["run"];
  if (typeof body !== "string") {
    throw new Error(`expected runs.steps[${index}] to be a run step`);
  }
  return body;
}

function installScript(): string {
  return runBody(0);
}

/**
 * The shell that actually executes, with comment lines removed. The comments
 * explain *why* a rule exists and necessarily name the thing being banned
 * (`python3`, `wp --version`), so a ban asserted over raw text would forbid
 * documenting the ban.
 */
function code(body: string): string {
  return body
    .split("\n")
    .filter((line) => !/^\s*#/u.test(line))
    .join("\n");
}

/** The tool-cache arch segment for the machine running the suite. */
const TOOL_ARCH = process.arch === "arm64" ? "arm64" : "x64";

describe("setup-wp binary install", () => {
  it("downloads from the public release repo with no API call, no token, and no python3", () => {
    expect(dig(action, "inputs", "release-repo", "default")).toBe("webpresso/app-releases");

    const script = installScript();
    expect(script).toInclude(
      'base_url="https://github.com/${WP_RELEASE_REPO}/releases/download/v${WP_VERSION}"',
    );
    expect(script).not.toInclude("api.github.com");
    expect(script, "the asset host redirects; curl must follow it").toInclude("curl -fsSL");
    expect(code(script), "the runner image must not need a python3 for this").not.toInclude(
      "python3",
    );

    // The install step must not be able to see a token at all: a public
    // download that quietly depends on one is how the private-repo coupling
    // came back last time.
    const installEnv = Object.keys(asRecord(dig(steps[0], "env"), "runs.steps[0].env"));
    expect(installEnv).toStrictEqual([
      "WP_VERSION",
      "WP_RELEASE_REPO",
      "WP_CHECKSUM",
      "WP_PACKAGE_ROOT",
    ]);
  });

  it("never identifies an installed binary by `wp --version`", () => {
    // Every published standalone binary prints 0.0.0 (it reports the product
    // axis from a package root it does not carry), so any equality assertion
    // against the pinned version is guaranteed to fail.
    for (const body of steps
      .map((step) => step["run"])
      .filter((body): body is string => typeof body === "string")) {
      expect(code(body)).not.toMatch(/wp\s+--version/u);
    }
  });

  it("short-circuits on the tool cache before touching the network", () => {
    const script = installScript();
    expect(script.indexOf("RUNNER_TOOL_CACHE")).toBeLessThan(script.indexOf("curl -fsSL"));
    expect(script).toInclude(
      'cache_root="${RUNNER_TOOL_CACHE:-/opt/hostedtoolcache}/wp/${WP_VERSION}/${tool_arch}"',
    );
  });

  it("puts a cached wp on PATH without downloading anything", () => {
    const cacheRoot = makeTempDir("setup-wp-toolcache-");
    const versionDir = join(cacheRoot, "wp", "9.9.9", TOOL_ARCH);
    mkdirSync(versionDir, { recursive: true });
    const cachedBinary = join(versionDir, "wp");
    const cachedBody = "#!/bin/sh\nexit 0\n";
    writeFileSync(cachedBinary, cachedBody);
    chmodSync(cachedBinary, 0o755);
    // The digest record setup-wp seeds next to a binary it verified; a hit
    // without one (or a checksum input) is treated as a miss.
    writeFileSync(
      join(versionDir, "wp.sha256"),
      `${createHash("sha256").update(cachedBody).digest("hex")}\n`,
    );

    const { result, githubPath, githubEnv } = runScript(installScript(), {
      WP_VERSION: "9.9.9",
      // A repository that cannot resolve: any download attempt fails the step.
      WP_RELEASE_REPO: "webpresso/does-not-exist",
      WP_CHECKSUM: "",
      WP_PACKAGE_ROOT: "false",
      RUNNER_TOOL_CACHE: cacheRoot,
    });

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toInclude("tool-cache hit");
    expect(result.stdout).not.toInclude("downloading");
    expect(githubPath.trim()).toBe(versionDir);
    expect(githubEnv.trim()).toBe(`WP_INSTALL_DIR=${versionDir}`);
  });

  it("rejects a range, a dist-tag, or anything else that is not exact semver", () => {
    for (const version of ["1.2", "^3.3.6", "latest", ""]) {
      const { result } = runScript(installScript(), {
        WP_VERSION: version,
        WP_RELEASE_REPO: "webpresso/app-releases",
        WP_CHECKSUM: "",
        WP_PACKAGE_ROOT: "false",
        RUNNER_TOOL_CACHE: makeTempDir("setup-wp-empty-cache-"),
      });
      expect(result.status, `expected '${version}' to be rejected`).toBe(2);
      expect(result.stdout).toInclude("must be exact semver");
    }
  });
});

describe("setup-wp package root", () => {
  it("is opt-in and off by default", () => {
    expect(dig(action, "inputs", "package-root", "default")).toBe("false");
    // Install, then sign-in (test/setup-wp-auth.test.ts); the package root is
    // part of the install step.
    expect(steps).toHaveLength(2);
    expect(dig(steps[0], "env", "WP_PACKAGE_ROOT")).toBe("${{ inputs.package-root }}");

    // The package-root exports sit behind the opt-in flag; a default install
    // must not point wp at a package root it never extracted.
    const install = installScript();
    expect(install.indexOf('"${WP_PACKAGE_ROOT}" != "true"')).toBeLessThan(
      install.indexOf('append_github_env "WEBPRESSO_PACKAGE_ROOT"'),
    );
    for (const name of ["WEBPRESSO_AGENT_KIT_ROOT", "WP_AGENT_KIT_PACKAGE_ROOT"]) {
      expect(install, `${name} is a retired env name`).not.toInclude(name);
    }
  });

  it("fails loudly when the package root has no catalog", () => {
    // The caller-visible contract is the catalog, not "a tarball extracted".
    // wp setup/sync/audit resolve templates and blueprint migrations from it,
    // so a root without catalog/ is useless and must not pass silently.
    const body = runBody(0);
    expect(body).toMatch(/catalog[\s\S]{0,200}exit \d/u);
  });

  it("reads the package root from the public release, with no token and no fallback", () => {
    const body = runBody(0);

    // Same release as the binary: one source, one version axis.
    expect(body).toInclude("${WP_RELEASE_REPO}/releases/download/v${WP_VERSION}");

    // No credential anywhere in the step, and no private-repo escape hatch.
    // Both existed before and cost the same two things every time: a cross-repo
    // token, and a pin to the retired 3.x line, because the public 0.0.x line
    // has no matching source tag. A "fallback" would have preserved both and
    // let a misconfigured caller drift back onto the retired line silently.
    expect(body).not.toInclude("GITHUB_TOKEN");
    expect(body).not.toInclude("Authorization");
    // The source-tarball API endpoint specifically -- the word "tarball" also
    // appears in the error text that tells a maintainer to publish the asset.
    expect(body).not.toMatch(/\/tarball\//u);
    expect(body).not.toInclude("api.github.com");
    expect(action).not.toHaveProperty("inputs.github-token");
    expect(dig(action, "inputs", "package-root-repo")).toBeUndefined();
    expect(dig(action, "inputs", "package-root-ref")).toBeUndefined();
  });

  it("refuses newline injection when writing GITHUB_ENV or GITHUB_PATH", () => {
    const cacheRoot = makeTempDir("setup-wp-newline-cache-");
    const versionDir = join(cacheRoot, "wp", "9.9.9", TOOL_ARCH);
    mkdirSync(versionDir, { recursive: true });
    const cachedBinary = join(versionDir, "wp");
    const cachedBody = "#!/bin/sh\nexit 0\n";
    writeFileSync(cachedBinary, cachedBody);
    chmodSync(cachedBinary, 0o755);
    writeFileSync(
      join(versionDir, "wp.sha256"),
      `${createHash("sha256").update(cachedBody).digest("hex")}\n`,
    );

    const { result, githubEnv, githubPath } = runScript(installScript(), {
      WP_VERSION: "9.9.9",
      WP_RELEASE_REPO: "webpresso/does-not-exist",
      WP_CHECKSUM: "",
      WP_PACKAGE_ROOT: "false",
      RUNNER_TOOL_CACHE: `${cacheRoot}\nEVIL_VAR=injected`,
    });

    // RUNNER_TOOL_CACHE with a newline misses cache and fails download or refuses
    // directly if cached_dir has a newline; test direct injection via NODE_PATH on
    // a cache hit with package-root=true.
    expect(result.status).not.toBe(0);

    mkdirSync(join(versionDir, "package-root", "catalog"), { recursive: true });
    writeFileSync(join(versionDir, "package-root", "catalog", "x"), "x\n");
    const pkgRun = runScript(installScript(), {
      WP_VERSION: "9.9.9",
      WP_RELEASE_REPO: "webpresso/does-not-exist",
      WP_CHECKSUM: "",
      WP_PACKAGE_ROOT: "true",
      RUNNER_TOOL_CACHE: cacheRoot,
      NODE_PATH: "/safe/path\nLD_PRELOAD=/tmp/evil.so",
    });

    expect(pkgRun.result.status).toBe(22);
    expect(pkgRun.result.stdout).toInclude("refusing to write NODE_PATH containing newline");
    expect(pkgRun.githubEnv).not.toInclude("LD_PRELOAD");
    expect(pkgRun.githubPath).toBe(`${versionDir}\n`);
    expect(githubEnv).toBe("");
    expect(githubPath).toBe("");
  });
});
