import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// BEGIN_OIDC_CORE
const DEFAULT_MERGE_QUEUE_URL = "https://merge-queue.webpresso.ai";
const OIDC_ATTEMPT_TIMEOUT_MS = 10000;
const OIDC_MAX_ATTEMPTS = 3;
const OIDC_BACKOFF_BASE_MS = [1000, 2000];
const OIDC_MAX_JITTER_PER_RETRY_MS = 250;
const RETRYABLE_HTTP_STATUSES = new Set([500, 502, 503, 504]);

class OidcFatalError extends Error {
  constructor(message) {
    super(message);
    this.name = "OidcFatalError";
  }
}

class OidcTransientHttpError extends Error {
  constructor(message, status, response = null) {
    super(message);
    this.name = "OidcTransientHttpError";
    this.status = status;
    this.response = response;
  }
}

function isRetryableHttpStatus(status) {
  return RETRYABLE_HTTP_STATUSES.has(status);
}

function isRetryableFetchError(err) {
  if (err instanceof TypeError) return true;
  if (err != null && typeof err === "object" && err.name === "TimeoutError") return true;
  return false;
}

function computeRetryDelayMs(retryIndex, env = process.env, random = Math.random) {
  const overrideRaw = env.OIDC_RETRY_DELAY_MS;
  if (overrideRaw !== undefined && String(overrideRaw).trim() !== "") {
    const parsed = Number(overrideRaw);
    return Number.isFinite(parsed) ? Math.min(10000, Math.max(0, Math.trunc(parsed))) : 0;
  }
  const lastDelay = OIDC_BACKOFF_BASE_MS[OIDC_BACKOFF_BASE_MS.length - 1];
  const base = OIDC_BACKOFF_BASE_MS[retryIndex] ?? lastDelay;
  const jitter = Math.min(
    OIDC_MAX_JITTER_PER_RETRY_MS,
    Math.max(0, Math.floor(random() * (OIDC_MAX_JITTER_PER_RETRY_MS + 1))),
  );
  return base + jitter;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasControlNewline(value) {
  return /[\r\n\0]/u.test(value);
}

function sanitizeWorkflowMessage(message) {
  return String(message)
    .replace(/[\r\n\0]+/gu, " ")
    .trim();
}

function defaultWriteOutputs(entries, env = process.env) {
  const outputPath = env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(entries).map(([k, v]) => {
    const key = String(k);
    const val = String(v);
    if (hasControlNewline(key) || hasControlNewline(val)) {
      throw new OidcFatalError(`Unsafe control character in GITHUB_OUTPUT entry '${key}'.`);
    }
    return `${key}=${val}`;
  });
  appendFileSync(outputPath, `${lines.join("\n")}\n`);
}

async function runWithOidcRetry(fn, options = {}) {
  const maxAttempts = options.maxAttempts ?? OIDC_MAX_ATTEMPTS;
  const env = options.env ?? process.env;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const log = options.log ?? console.log;
  const label = options.label ?? "OIDC request";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      const isTransientHttp = err instanceof OidcTransientHttpError;
      const retryable = isTransientHttp || isRetryableFetchError(err);
      if (!retryable || attempt >= maxAttempts) {
        if (isTransientHttp && err.response != null) {
          return err.response;
        }
        throw err;
      }
      const detail = isTransientHttp
        ? `HTTP ${err.status}`
        : err instanceof Error
          ? err.name || "NetworkError"
          : "NetworkError";
      log(
        `::warning::${label} failed (${detail}) on attempt ${attempt}/${maxAttempts}; retrying with a fresh OIDC token.`,
      );
      const delayMs = computeRetryDelayMs(attempt - 1, env, random);
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }
  throw new OidcFatalError(`${label} exhausted ${maxAttempts} attempts.`);
}

async function mintOidcJwtOnce(oidcUrl, requestToken, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const log = options.log ?? console.log;
  const oidcRes = await fetchImpl(oidcUrl, {
    headers: { Authorization: `Bearer ${requestToken}` },
    signal: AbortSignal.timeout(OIDC_ATTEMPT_TIMEOUT_MS),
  });
  if (!oidcRes.ok) {
    const message = `Failed to mint GitHub OIDC token (HTTP ${oidcRes.status}).`;
    if (isRetryableHttpStatus(oidcRes.status)) {
      throw new OidcTransientHttpError(message, oidcRes.status, null);
    }
    throw new OidcFatalError(message);
  }
  const oidcPayload = await oidcRes.json();
  const jwt = typeof oidcPayload?.value === "string" ? oidcPayload.value.trim() : "";
  if (!jwt || hasControlNewline(jwt)) {
    throw new OidcFatalError("GitHub OIDC endpoint returned an invalid token.");
  }
  log(`::add-mask::${jwt}`);
  return jwt;
}

async function mintOidcJwt(oidcUrl, requestToken, options = {}) {
  return runWithOidcRetry(() => mintOidcJwtOnce(oidcUrl, requestToken, options), {
    ...options,
    label: "GitHub OIDC token mint",
  });
}

async function callReleaseSession(baseUrl, oidcUrl, requestToken, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return runWithOidcRetry(
    async () => {
      const oidcJwt = await mintOidcJwtOnce(oidcUrl, requestToken, options);
      const res = await fetchImpl(`${baseUrl}/api/v1/oidc/release-session`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${oidcJwt}`,
          "Content-Type": "application/json",
          "User-Agent": "webpresso-github-actions/1.0",
        },
        body: "{}",
        signal: AbortSignal.timeout(OIDC_ATTEMPT_TIMEOUT_MS),
      });
      if (isRetryableHttpStatus(res.status)) {
        throw new OidcTransientHttpError(
          `Webpresso Merge Queue OIDC release-session returned HTTP ${res.status}.`,
          res.status,
          res,
        );
      }
      return res;
    },
    {
      ...options,
      label: "Webpresso Merge Queue OIDC release-session",
    },
  );
}

async function runOidcReleaseSession(options = {}) {
  const env = options.env ?? process.env;
  const log = options.log ?? console.log;
  const fallbackWrite = (entries) => defaultWriteOutputs(entries, env);
  const writeOutputs = options.writeOutputs ?? fallbackWrite;

  const explicitRaw = (env.MERGE_QUEUE_URL ?? "").trim();
  const isExplicit = explicitRaw !== "";
  const rawUrl = isExplicit ? explicitRaw : DEFAULT_MERGE_QUEUE_URL;

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new OidcFatalError("Invalid merge_queue_url.");
  }
  if (parsedUrl.protocol !== "https:") {
    throw new OidcFatalError("merge_queue_url must use https://.");
  }

  const baseUrl = rawUrl.replace(/\/+$/u, "");
  const audience = parsedUrl.origin;

  const requestUrl = (env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "").trim();
  const requestToken = (env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ?? "").trim();
  if (!requestUrl || !requestToken) {
    writeOutputs({
      ran: "false",
      repo_id: "",
      hold: "false",
      hold_release_token: "",
      app_token: "",
      app_slug: "",
      bot_user_id: "",
    });
    return { ran: false };
  }

  const sep = requestUrl.includes("?") ? "&" : "?";
  const oidcUrl = `${requestUrl}${sep}audience=${encodeURIComponent(audience)}`;

  const res = await callReleaseSession(baseUrl, oidcUrl, requestToken, options);

  if (res.status === 404) {
    let errBody = null;
    try {
      errBody = await res.json();
    } catch {
      errBody = null;
    }
    if (!isExplicit && errBody?.error === "unregistered_repository") {
      log(
        "::notice::Repository is not enrolled in Webpresso Merge Queue; proceeding with GITHUB_TOKEN.",
      );
      writeOutputs({
        ran: "false",
        repo_id: "",
        hold: "false",
        hold_release_token: "",
        app_token: "",
        app_slug: "",
        bot_user_id: "",
      });
      return { ran: false };
    }
    throw new OidcFatalError("Webpresso Merge Queue OIDC release-session returned HTTP 404.");
  }

  if (!res.ok) {
    let errCode = "";
    try {
      const errBody = await res.json();
      const errCodeRe = /^[a-z0-9_:-]{1,64}$/i;
      if (typeof errBody?.error === "string" && errCodeRe.test(errBody.error)) {
        errCode = ` (${errBody.error})`;
      }
    } catch {
      errCode = "";
    }
    throw new OidcFatalError(
      `Webpresso Merge Queue OIDC release-session failed with HTTP ${res.status}${errCode}.`,
    );
  }

  const data = await res.json();
  const hold = data?.hold === true;
  if (
    data?.ok !== true ||
    typeof data?.token !== "string" ||
    hasControlNewline(data.token) ||
    (!hold && !data.token) ||
    typeof data?.appSlug !== "string" ||
    !data.appSlug ||
    hasControlNewline(data.appSlug) ||
    !Number.isInteger(data?.botUserId) ||
    !Number.isInteger(data?.repoId)
  ) {
    throw new OidcFatalError("Invalid release-session payload from Webpresso Merge Queue.");
  }

  if (data.token !== "") {
    log(`::add-mask::${data.token}`);
  }
  const holdReleaseToken =
    typeof data.holdReleaseToken === "string" ? data.holdReleaseToken.trim() : "";
  if (hasControlNewline(holdReleaseToken)) {
    throw new OidcFatalError("Invalid release-session payload from Webpresso Merge Queue.");
  }
  if (holdReleaseToken !== "") {
    log(`::add-mask::${holdReleaseToken}`);
  }

  if (hold) {
    log(
      "::notice::Merge queue release hold is active for a queued Version Packages PR; skipping changesets/action.",
    );
  }

  const outputs = {
    ran: "true",
    repo_id: String(data.repoId),
    hold: hold ? "true" : "false",
    hold_release_token: holdReleaseToken,
    app_token: data.token,
    app_slug: data.appSlug,
    bot_user_id: String(data.botUserId),
  };
  writeOutputs(outputs);
  return { ran: true, outputs };
}

function runCli(options = {}) {
  const errorLog = options.errorLog ?? console.error;
  const exit = options.exit ?? ((code) => process.exit(code));
  return runOidcReleaseSession(options).catch((err) => {
    const rawMsg =
      err instanceof Error
        ? err.name === "TimeoutError"
          ? "OIDC release session request timed out."
          : err.message
        : "OIDC release session failed";
    errorLog(`::error::${sanitizeWorkflowMessage(rawMsg)}`);
    exit(1);
  });
}
// END_OIDC_CORE

export {
  DEFAULT_MERGE_QUEUE_URL,
  OIDC_ATTEMPT_TIMEOUT_MS,
  OIDC_BACKOFF_BASE_MS,
  OIDC_MAX_ATTEMPTS,
  OIDC_MAX_JITTER_PER_RETRY_MS,
  OidcFatalError,
  OidcTransientHttpError,
  RETRYABLE_HTTP_STATUSES,
  callReleaseSession,
  computeRetryDelayMs,
  isRetryableFetchError,
  isRetryableHttpStatus,
  mintOidcJwt,
  mintOidcJwtOnce,
  runCli,
  runOidcReleaseSession,
  runWithOidcRetry,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runCli();
}
