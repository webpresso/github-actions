import { afterEach, describe, expect, it, jest } from "bun:test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { REPO_ROOT, WORKFLOW_RELEASE, extractHeredocs, readRepoFile } from "./helpers.ts";

const MODULE_PATH = join(REPO_ROOT, ".github", "scripts", "oidc-release-session.ts");
const {
  OIDC_ATTEMPT_TIMEOUT_MS,
  OIDC_BACKOFF_BASE_MS,
  OIDC_MAX_ATTEMPTS,
  OIDC_MAX_JITTER_PER_RETRY_MS,
  callReleaseSession,
  mintOidcJwt,
  runOidcReleaseSession,
} = await import(pathToFileURL(MODULE_PATH).href);
const OIDC_URL = "https://token.actions.test/id?audience=https%3A%2F%2Fmerge-queue.webpresso.ai";
const REQUEST_TOKEN = "req-tok-1";
const BASE_URL = "https://merge-queue.webpresso.ai";

function extractCoreBlock(source: string, indent = ""): string {
  const startMarker = `${indent}// BEGIN_OIDC_CORE\n`;
  const endMarker = `${indent}// END_OIDC_CORE`;
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Could not find BEGIN_OIDC_CORE / END_OIDC_CORE markers");
  }
  const body = source.slice(start + startMarker.length, end);
  if (!indent) return body;
  return body
    .split("\n")
    .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
    .join("\n");
}

function makeJsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

describe("oidc-release-session module & workflow parity", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("keeps the extracted .github/scripts/oidc-release-session.ts core byte-identical to changesets-release.yml", () => {
    const moduleSource = readRepoFile(MODULE_PATH);
    const heredocs = extractHeredocs(readRepoFile(WORKFLOW_RELEASE));
    const workflowBody = heredocs[0]?.body ?? "";

    const moduleCore = extractCoreBlock(moduleSource);
    const workflowCore = extractCoreBlock(workflowBody, "          ");
    expect(workflowCore).toBe(moduleCore);
  });

  it("bounds worst-case retry elapsed time to 33.5s (3 * 10s + 1s + 2s + <=500ms jitter)", () => {
    expect(OIDC_ATTEMPT_TIMEOUT_MS).toBe(10_000);
    expect(OIDC_MAX_ATTEMPTS).toBe(3);
    expect(OIDC_BACKOFF_BASE_MS).toStrictEqual([1000, 2000]);
    expect(OIDC_MAX_JITTER_PER_RETRY_MS * 2).toBeLessThanOrEqual(500);
    const worstCaseMs =
      OIDC_MAX_ATTEMPTS * OIDC_ATTEMPT_TIMEOUT_MS +
      OIDC_BACKOFF_BASE_MS[0]! +
      OIDC_BACKOFF_BASE_MS[1]! +
      OIDC_MAX_JITTER_PER_RETRY_MS * 2;
    expect(worstCaseMs).toBe(33_500);
  });

  it("follows exact 1s after attempt 1 and 2s after attempt 2 (+ jitter) backoff schedule under fake timers", async () => {
    jest.useFakeTimers();

    const mintAttemptTimes: number[] = [];
    const logs: string[] = [];
    let attempt = 0;
    const startTime = Date.now();

    const fetchImpl = async (_url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      attempt += 1;
      mintAttemptTimes.push(Date.now() - startTime);
      if (attempt < 3) {
        return makeJsonResponse(503, {});
      }
      return makeJsonResponse(200, { value: "jwt-after-backoff" });
    };

    // random = 0.8 => floor(0.8 * 251) = 200ms jitter per retry (400ms total <= 500ms)
    const promise = mintOidcJwt(OIDC_URL, REQUEST_TOKEN, {
      fetchImpl,
      env: {},
      random: () => 0.8,
      log: (msg: string) => logs.push(msg),
    });

    await flushMicrotasks();
    expect(attempt).toBe(1);
    expect(mintAttemptTimes).toStrictEqual([0]);

    // Before 1000 + 200 = 1200ms, attempt 2 must not have fired.
    jest.advanceTimersByTime(1199);
    await flushMicrotasks();
    expect(attempt).toBe(1);

    jest.advanceTimersByTime(1);
    await flushMicrotasks();
    expect(attempt).toBe(2);
    expect(mintAttemptTimes).toStrictEqual([0, 1200]);

    // Before 2000 + 200 = 2200ms after attempt 2, attempt 3 must not have fired.
    jest.advanceTimersByTime(2199);
    await flushMicrotasks();
    expect(attempt).toBe(2);

    jest.advanceTimersByTime(1);
    const jwt = await promise;
    expect(jwt).toBe("jwt-after-backoff");
    expect(attempt).toBe(3);
    expect(mintAttemptTimes).toStrictEqual([0, 1200, 3400]);
    expect(logs).toContain("::add-mask::jwt-after-backoff");
  });

  it("retries mintOidcJwt on HTTP 500/502/503/504 and recovers on attempt 3", async () => {
    for (const status of [500, 502, 503, 504]) {
      jest.useFakeTimers();
      let calls = 0;
      const promise = mintOidcJwt(OIDC_URL, REQUEST_TOKEN, {
        fetchImpl: async (_url: string, init?: RequestInit) => {
          expect(init?.signal).toBeInstanceOf(AbortSignal);
          calls += 1;
          if (calls < 3) return makeJsonResponse(status, {});
          return makeJsonResponse(200, { value: `jwt-${status}` });
        },
        env: {},
        random: () => 0,
        log: () => {},
      });

      await flushMicrotasks();
      expect(calls).toBe(1);
      jest.advanceTimersByTime(1000);
      await flushMicrotasks();
      expect(calls).toBe(2);
      jest.advanceTimersByTime(2000);
      const jwt = await promise;
      expect(jwt).toBe(`jwt-${status}`);
      expect(calls).toBe(3);
      jest.useRealTimers();
    }
  });

  it("retries callReleaseSession across 500/502/503/504 with a fresh OIDC JWT each attempt", async () => {
    for (const status of [500, 502, 503, 504]) {
      jest.useFakeTimers();
      let mintCalls = 0;
      let releaseCalls = 0;
      const seenAuthHeaders: string[] = [];

      const promise = callReleaseSession(BASE_URL, OIDC_URL, REQUEST_TOKEN, {
        fetchImpl: async (url: string, init?: RequestInit) => {
          expect(init?.signal).toBeInstanceOf(AbortSignal);
          if (url === OIDC_URL) {
            mintCalls += 1;
            return makeJsonResponse(200, { value: `fresh-jwt-${mintCalls}` });
          }
          releaseCalls += 1;
          seenAuthHeaders.push((init?.headers as Record<string, string>)?.Authorization ?? "");
          if (releaseCalls < 3) {
            return makeJsonResponse(status, { error: "transient_upstream" });
          }
          return makeJsonResponse(200, {
            ok: true,
            repoId: 42,
            hold: false,
            holdReleaseToken: "42.lease",
            token: "ghs_ok",
            appSlug: "webpresso-merge-queue",
            botUserId: 999,
          });
        },
        env: {},
        random: () => 0,
        log: () => {},
      });

      await flushMicrotasks();
      expect(releaseCalls).toBe(1);
      jest.advanceTimersByTime(1000);
      await flushMicrotasks();
      expect(releaseCalls).toBe(2);
      jest.advanceTimersByTime(2000);
      const res = await promise;
      expect(res.ok).toBe(true);
      expect(mintCalls).toBe(3);
      expect(releaseCalls).toBe(3);
      expect(seenAuthHeaders).toStrictEqual([
        "Bearer fresh-jwt-1",
        "Bearer fresh-jwt-2",
        "Bearer fresh-jwt-3",
      ]);
      jest.useRealTimers();
    }
  });

  it("recovers from TimeoutError and fetch network TypeError across mintOidcJwt and callReleaseSession", async () => {
    jest.useFakeTimers();
    let mintCalls = 0;
    let releaseCalls = 0;

    const promise = callReleaseSession(BASE_URL, OIDC_URL, REQUEST_TOKEN, {
      fetchImpl: async (url: string, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        if (url === OIDC_URL) {
          mintCalls += 1;
          if (mintCalls === 1) {
            throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
          }
          return makeJsonResponse(200, { value: `jwt-${mintCalls}` });
        }
        releaseCalls += 1;
        if (releaseCalls === 1) {
          throw new TypeError("fetch failed");
        }
        return makeJsonResponse(200, { ok: true });
      },
      env: {},
      random: () => 0,
      log: () => {},
    });

    await flushMicrotasks();
    // Attempt 1 failed inside mintOidcJwt with TimeoutError
    expect(mintCalls).toBe(1);
    expect(releaseCalls).toBe(0);

    jest.advanceTimersByTime(1000);
    await flushMicrotasks();
    // Attempt 2: mintOidcJwt succeeded, release-session threw TypeError
    expect(mintCalls).toBe(2);
    expect(releaseCalls).toBe(1);

    jest.advanceTimersByTime(2000);
    const res = await promise;
    expect(res.ok).toBe(true);
    expect(mintCalls).toBe(3);
    expect(releaseCalls).toBe(2);
  });

  it("fails immediately without retry on non-retryable 4xx errors", async () => {
    for (const status of [400, 401, 403, 404]) {
      // 4xx during mintOidcJwt
      let mintCalls = 0;
      await expect(
        mintOidcJwt(OIDC_URL, REQUEST_TOKEN, {
          fetchImpl: async () => {
            mintCalls += 1;
            return makeJsonResponse(status, {});
          },
          env: {},
          sleep: async () => {
            throw new Error("sleep must not be called on 4xx");
          },
          log: () => {},
        }),
      ).rejects.toThrow(`Failed to mint GitHub OIDC token (HTTP ${status}).`);
      expect(mintCalls).toBe(1);

      // 4xx during release-session
      let releaseCalls = 0;
      const outputs: Record<string, string>[] = [];
      await expect(
        runOidcReleaseSession({
          env: {
            MERGE_QUEUE_URL: "https://custom-mq.example.com",
            ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.test/id",
            ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
          },
          fetchImpl: async (url: string) => {
            if (url.startsWith("https://token.actions.test/")) {
              return makeJsonResponse(200, { value: "jwt-4xx" });
            }
            releaseCalls += 1;
            return makeJsonResponse(status, { error: "denied" });
          },
          sleep: async () => {
            throw new Error("sleep must not be called on 4xx");
          },
          log: () => {},
          writeOutputs: (entries: Record<string, string>) => outputs.push(entries),
        }),
      ).rejects.toThrow(`HTTP ${status}`);
      expect(releaseCalls).toBe(1);
      expect(outputs).toStrictEqual([]);
    }
  });

  it("exhausts after exactly 3 attempts on persistent 5xx, TypeError, and TimeoutError", async () => {
    // Persistent 502 on release-session
    jest.useFakeTimers();
    let releaseCalls = 0;
    const err502Promise = runOidcReleaseSession({
      env: {
        ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.test/id",
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
      },
      fetchImpl: async (url: string) => {
        if (url.startsWith("https://token.actions.test/")) {
          return makeJsonResponse(200, { value: "jwt-exhaust" });
        }
        releaseCalls += 1;
        return makeJsonResponse(502, { error: "github_bot_lookup_failed" });
      },
      random: () => 0,
      log: () => {},
      writeOutputs: () => {},
    });
    const caught502 = err502Promise.catch((err: unknown) => err);
    await flushMicrotasks();
    expect(releaseCalls).toBe(1);
    jest.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(releaseCalls).toBe(2);
    jest.advanceTimersByTime(2000);
    const err502 = await caught502;
    expect(err502).toBeInstanceOf(Error);
    expect((err502 as Error).message).toBe(
      "Webpresso Merge Queue OIDC release-session failed with HTTP 502 (github_bot_lookup_failed).",
    );
    expect(releaseCalls).toBe(3);
    jest.useRealTimers();

    // Persistent TimeoutError
    jest.useFakeTimers();
    let timeoutCalls = 0;
    const timeoutPromise = mintOidcJwt(OIDC_URL, REQUEST_TOKEN, {
      fetchImpl: async () => {
        timeoutCalls += 1;
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      },
      env: {},
      random: () => 0,
      log: () => {},
    });
    const caughtTimeout = timeoutPromise.catch((err: unknown) => err);
    await flushMicrotasks();
    jest.advanceTimersByTime(1000);
    await flushMicrotasks();
    jest.advanceTimersByTime(2000);
    const errTimeout = await caughtTimeout;
    expect((errTimeout as Error).name).toBe("TimeoutError");
    expect(timeoutCalls).toBe(3);
    jest.useRealTimers();

    // Persistent TypeError
    jest.useFakeTimers();
    let networkCalls = 0;
    const networkPromise = callReleaseSession(BASE_URL, OIDC_URL, REQUEST_TOKEN, {
      fetchImpl: async (url: string) => {
        if (url === OIDC_URL) return makeJsonResponse(200, { value: "jwt-net" });
        networkCalls += 1;
        throw new TypeError("fetch failed");
      },
      env: {},
      random: () => 0,
      log: () => {},
    });
    const caughtNetwork = networkPromise.catch((err: unknown) => err);
    await flushMicrotasks();
    jest.advanceTimersByTime(1000);
    await flushMicrotasks();
    jest.advanceTimersByTime(2000);
    const errNetwork = await caughtNetwork;
    expect(errNetwork).toBeInstanceOf(TypeError);
    expect(networkCalls).toBe(3);
  });

  it("rejects control newlines in OIDC JWTs and remote release-session fields to block workflow-command/output injection", async () => {
    const outputs: Record<string, string>[] = [];
    await expect(
      runOidcReleaseSession({
        env: {
          ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.test/id",
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
        },
        fetchImpl: async (url: string) => {
          if (url.startsWith("https://token.actions.test/")) {
            return makeJsonResponse(200, { value: "jwt-ok" });
          }
          return makeJsonResponse(200, {
            ok: true,
            repoId: 42,
            hold: false,
            holdReleaseToken: "42.lease",
            token: "ghs_ok\n::warning::injected",
            appSlug: "webpresso-merge-queue",
            botUserId: 999,
          });
        },
        log: () => {},
        writeOutputs: (entries: Record<string, string>) => outputs.push(entries),
      }),
    ).rejects.toThrow("Invalid release-session payload from Webpresso Merge Queue.");
    expect(outputs).toStrictEqual([]);
  });
});
