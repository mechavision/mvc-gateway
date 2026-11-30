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

test("the two dev app shortcuts keep their query parameters", async () => {
  for (const [path, destination] of [
    ["/app?from=shortcut", "/aerovision?from=shortcut"],
    ["/app/join?invite=fixture-42&returnTo=%2Fjobs", "/aerovision/register?invite=fixture-42&returnTo=%2Fjobs"],
  ]) {
    const response = await route(shortOrigin + path);
    assert.equal(response.status, 307);
    assert.equal(getRedirectUrl(response), hostedDevOrigin + destination);
  }
});

test("other dev short-host paths keep the existing forwarding behavior", async () => {
  for (const path of ["/", "/aerovision/api/health?probe=1", "/app/join/extra?invite=fixture-42", "/founders"]) {
    const response = await route(shortOrigin + path);
    assert.equal(response.status, 307);
    assert.equal(getRedirectUrl(response), hostedDevOrigin + path);
  }
});

test("the dev shortcuts only match the exact dev hostname", async () => {
  for (const host of ["machinist.co", "devXmachinistXco", "dev.machinist.co.example"]) {
    for (const path of ["/app", "/app/join"]) {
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
