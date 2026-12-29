import { describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  inlineDopplerHelper,
  projectWorkflow,
  syncWorkflows,
  type ReusableWorkflow,
} from "#forgejo-workflows";
import { loadYaml, makeTempDir, REPO_ROOT } from "./helpers.ts";

describe("Forgejo workflow discovery and reusable job privileges", () => {
  it("observes same-size edits when reading a workflow again", () => {
    const dir = makeTempDir("forgejo-yaml-");
    const path = join(dir, "workflow.yml");
    try {
      writeFileSync(path, "name: preview");
      expect(loadYaml(path)).toEqual({ name: "preview" });
      writeFileSync(path, "name: release");
      expect(loadYaml(path)).toEqual({ name: "release" });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("keeps the complete host directory in sync, including push and tag triggers", () => {
    syncWorkflows(true);
    const dir = join(REPO_ROOT, ".forgejo/workflows");
    expect(readdirSync(dir).sort()).toEqual([
      "changesets-release.yml",
      "cloudflare-preview.yml",
      "cloudflare-production.yml",
      "self-test.yml",
      "update-major-tag.yml",
      "webpresso-audit.yml",
      "webpresso-ci.yml",
    ]);
    for (const name of ["self-test.yml", "update-major-tag.yml"]) {
      expect(readFileSync(join(dir, name))).toEqual(
        readFileSync(join(REPO_ROOT, ".github/workflows", name)),
      );
    }
  });

  for (const name of [
    "cloudflare-preview",
    "cloudflare-production",
    "changesets-release",
    "webpresso-ci",
    "webpresso-audit",
  ]) {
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

  it("rewrites one Doppler helper body and refuses ambiguous shell boundaries", () => {
    const preview = readFileSync(
      join(REPO_ROOT, ".github/workflows/cloudflare-preview.yml"),
      "utf8",
    );
    const replacement = 'console.log("dummy helper");\n';
    const rendered = inlineDopplerHelper(preview, replacement);
    expect(rendered).toContain('          console.log("dummy helper");\n          BUN\n');
    expect(rendered).not.toContain('fetch("https://api.doppler.com/v3/auth/oidc"');
    expect(() => inlineDopplerHelper("", replacement)).toThrow("one Doppler");
    expect(() => inlineDopplerHelper(preview + preview, replacement)).toThrow("one Doppler");
    expect(() => inlineDopplerHelper(preview, "BUN\n")).toThrow("shell heredoc");
    const earlyTerminator = preview.replace(
      /(          cat > "\$\{DOPPLER_OIDC_HELPER\}" <<'BUN'\n)/u,
      "$1          BUN\n",
    );
    expect(earlyTerminator).not.toBe(preview);
    expect(() => inlineDopplerHelper(earlyTerminator, replacement)).toThrow("one Doppler");
    const opener = /^(          cat > "\$\{DOPPLER_OIDC_HELPER\}" <<'BUN'\n)/mu;
    const duplicateOpener = preview.replace(opener, "$1$1");
    for (const prefix of ["#", "true; "]) {
      const inactiveOpener = preview.replace(opener, "          " + prefix + "$1");
      expect(inactiveOpener).not.toBe(preview);
      expect(() => inlineDopplerHelper(inactiveOpener, replacement)).toThrow("opener");
    }
    const continuedCommand = preview.replace(
      opener,
      (_match, open) => "          echo preparing \\\n" + open,
    );
    expect(continuedCommand).not.toBe(preview);
    expect(() => inlineDopplerHelper(continuedCommand, replacement)).toThrow("shell setup");
    const closingPair = preview.match(/^          BUN\n          bun -e [^\n]+\n/mu)?.[0];
    if (!closingPair) throw new Error("The fixture must include the helper's closing pair");
    const duplicateCloserAndCheck = preview.replace(opener, (_match, open) => open + closingPair);
    expect(() => inlineDopplerHelper(duplicateOpener, replacement)).toThrow("opener");
    expect(() => inlineDopplerHelper(duplicateCloserAndCheck, replacement)).toThrow("terminator");
  });

  it("checks GitHub and Forgejo copies without writing and then repairs drift", () => {
    const dir = makeTempDir("generated-doppler-workflows-");
    try {
      for (const host of [".github", ".forgejo"]) {
        cpSync(join(REPO_ROOT, host, "workflows"), join(dir, host, "workflows"), {
          recursive: true,
        });
      }
      mkdirSync(join(dir, "scripts"));
      cpSync(join(REPO_ROOT, "scripts/doppler-oidc.cjs"), join(dir, "scripts/doppler-oidc.cjs"));
      for (const [host, message] of [
        [".github", "GitHub Doppler OIDC helper is stale"],
        [".forgejo", "cloudflare-preview.yml is stale"],
      ]) {
        const path = join(dir, host, "workflows/cloudflare-preview.yml");
        const original = readFileSync(path, "utf8");
        const stale = original.replace("Doppler OIDC requires", "Stale Doppler OIDC requires");
        expect(stale).not.toBe(original);
        writeFileSync(path, stale);
        expect(() => syncWorkflows(true, dir)).toThrow(message);
        expect(readFileSync(path, "utf8")).toBe(stale);
        syncWorkflows(false, dir);
        expect(readFileSync(path, "utf8")).toBe(original);
        syncWorkflows(true, dir);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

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
