const fs = require("node:fs");

async function main() {
  const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "";
  const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ?? "";
  const identity = process.env.DOPPLER_IDENTITY_ID ?? "";
  if (!requestUrl || !requestToken || !identity) {
    throw new Error(
      "Doppler OIDC requires GitHub id-token: write and a non-empty doppler_identity_id.",
    );
  }
  const oidcResponse = await fetch(requestUrl, {
    headers: { Authorization: `Bearer ${requestToken}` },
  });
  if (!oidcResponse.ok) {
    throw new Error(`GitHub OIDC token request failed with HTTP ${oidcResponse.status}.`);
  }
  const oidcPayload = await oidcResponse.json();
  const oidcToken = typeof oidcPayload?.value === "string" ? oidcPayload.value : "";
  if (!oidcToken) throw new Error("GitHub OIDC token response did not contain a token.");
  console.log(`::add-mask::${oidcToken}`);
  const dopplerResponse = await fetch("https://api.doppler.com/v3/auth/oidc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, token: oidcToken }),
  });
  if (!dopplerResponse.ok) {
    throw new Error(`Doppler OIDC exchange failed with HTTP ${dopplerResponse.status}.`);
  }
  const dopplerPayload = await dopplerResponse.json();
  const token = typeof dopplerPayload?.token === "string" ? dopplerPayload.token : "";
  if (!token) throw new Error("Doppler OIDC exchange did not return a token.");
  console.log(`::add-mask::${token}`);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `token=${token}\n`, "utf8");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
