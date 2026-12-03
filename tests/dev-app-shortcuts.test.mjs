import assert from "node:assert/strict";
import test from "node:test";
import {
  getRedirectUrl,
  getRewrittenUrl,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server.js";
import nextConfig from "../next.config.ts";

const shortOrigin = "https://dev.machinist.co";
const hostedDevOrigin = "https://dev.mechanicalvisioncorp.com";

function route(url) {
  return unstable_getResponseFromNextConfig({ url, nextConfig });
}

test("dev.machinist.co root and /app shortcuts stay on dev.machinist.co and keep query parameters", async () => {
  for (const [path, destination] of [
    ["/", "/aerovision"],
    ["/app?from=shortcut", "/aerovision?from=shortcut"],
    ["/app/join?invite=fixture-42&returnTo=%2Fjobs", "/aerovision/register?invite=fixture-42&returnTo=%2Fjobs"],
    ["/app/jobs/42?tab=review", "/aerovision/jobs/42?tab=review"],
  ]) {
    const response = await route(shortOrigin + path);
    assert.equal(response.status, 307, path);
    assert.equal(getRedirectUrl(response), shortOrigin + destination, path);
  }
});

test("dev.machinist.co proxies /aerovision and /pitch directly to hosted dev without bouncing", async () => {
  for (const [path, destination] of [
    ["/aerovision", "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision"],
    ["/aerovision/api/health?probe=1", "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/api/health?probe=1"],
    ["/aerovision/login", "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/login"],
    ["/pitch", "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch"],
    ["/pitch/robots", "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch/robots"],
  ]) {
    const response = await route(shortOrigin + path);
    assert.equal(getRedirectUrl(response), null, path);
    assert.equal(getRewrittenUrl(response), destination, path);
  }

  // Trailing-dot FQDN dev host must still route to hosted dev, never Production.
  const fqdnDev = await route("https://dev.machinist.co./aerovision/api/health");
  assert.equal(getRedirectUrl(fqdnDev), null);
  assert.equal(
    getRewrittenUrl(fqdnDev),
    "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/api/health",
  );

  // Legacy hosted-dev host continues proxying directly to hosted dev for CI and workers.
  const legacyDev = await route(`${hostedDevOrigin}/aerovision/api/health`);
  assert.equal(getRedirectUrl(legacyDev), null);
  assert.equal(
    getRewrittenUrl(legacyDev),
    "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/api/health",
  );
});

test("the dev rules only match the exact dev hostname", async () => {
  for (const host of ["devXmachinistXco", "dev.machinist.co.example"]) {
    for (const path of ["/", "/app", "/app/join"]) {
      const response = await route(`https://${host}${path}`);
      assert.equal(getRedirectUrl(response), null, `${host}${path}`);
    }
  }

  const production = await route("https://mechanicalvisioncorp.com/aerovision/api/health");
  assert.equal(getRedirectUrl(production), null);
  assert.equal(
    getRewrittenUrl(production),
    "https://aerovision-mvp.vercel.app/aerovision/api/health",
  );
});
