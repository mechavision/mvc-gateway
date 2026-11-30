import assert from "node:assert/strict";
import test from "node:test";
import {
  getRedirectUrl,
  getRewrittenUrl,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server.js";

const shortOrigin = "https://dev.machinist.co";
const legacyOrigin = "https://dev.mechanicalvisioncorp.com";
const deployment = "https://aerovision-abcdefgh1-mechavision.vercel.app";
const dev = { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "dev" };
let configLoadCount = 0;

async function loadConfig(overrides) {
  const envNames = ["VERCEL_ENV", "VERCEL_TARGET_ENV", "MACHINIST_DEV_APP_ORIGIN"];
  const prior = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const apply = (env) => {
    for (const name of envNames) {
      if (env[name] === undefined) delete process.env[name];
      else process.env[name] = env[name];
    }
  };
  apply(overrides);
  try {
    const importedConfig = await import(`../next.config.ts?test=${++configLoadCount}`);
    return importedConfig.default;
  } finally {
    apply(prior);
  }
}

async function request(nextConfig, url) {
  const response = await unstable_getResponseFromNextConfig({ nextConfig, url });
  return { status: response.status, redirect: getRedirectUrl(response), rewrite: getRewrittenUrl(response) };
}

test("dev keeps the signup and app shortcuts when routing is disabled", async () => {
  const config = await loadConfig(dev);
  for (const [source, target] of [
    ["/app?from=shortcut", "/aerovision?from=shortcut"],
    ["/app/join?invite=fixture-42&returnTo=%2Fjobs", "/aerovision/register?invite=fixture-42&returnTo=%2Fjobs"],
    ["/", "/"],
    ["/app/join/extra?invite=fixture-42", "/app/join/extra?invite=fixture-42"],
    ["/aerovision/api/health", "/aerovision/api/health"],
  ]) {
    const result = await request(config, shortOrigin + source);
    assert.equal(result.status, 307);
    assert.equal(result.redirect, legacyOrigin + target);
  }
});

test("the activated dev pilot proxies /app pages, endpoints, and assets with their queries", async () => {
  const config = await loadConfig({ ...dev, MACHINIST_DEV_APP_ORIGIN: deployment });
  const rewrites = await config.rewrites();
  // Vercel expands an optional empty splat with a trailing slash on the
  // upstream. Next removes that slash, which sends the browser back to /app.
  assert.deepEqual(rewrites.beforeFiles.slice(0, 2).map(({ source, destination }) => ({
    source, destination,
  })), [
    { source: "/app", destination: deployment + "/app" },
    { source: "/app/:path+", destination: deployment + "/app/:path*" },
  ]);
  for (const path of [
    "/app", "/app/join?invite=fixture-42&returnTo=%2Fjobs",
    "/app/api/auth/callback/google?state=fixture",
    "/app/_next/static/chunks/runtime.js",
  ]) {
    const result = await request(config, shortOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, deployment + path, path);
  }
  for (const path of ["/", "/applications", "/aerovision/api/health?probe=1", "/pitch"]) {
    const result = await request(config, shortOrigin + path);
    assert.equal(result.redirect, legacyOrigin + path);
  }
});

test("pilot configuration only affects the exact branded dev host", async () => {
  const normal = await loadConfig(dev);
  const pilot = await loadConfig({ ...dev, MACHINIST_DEV_APP_ORIGIN: deployment });
  for (const host of [
    "dev.mechanicalvisioncorp.com", "machinist.co", "mechanicalvisioncorp.com",
    "console.mechanicalvisioncorp.com", "dev.machinist.co.example", "devXmachinistXco",
  ]) {
    for (const path of ["/app", "/app/join", "/aerovision/api/health", "/pitch"]) {
      const url = `https://${host}${path}`;
      assert.deepEqual(await request(pilot, url), await request(normal, url));
    }
  }
});

test("other environments and invalid destinations keep the legacy redirect", async () => {
  for (const env of [
    { ...dev, MACHINIST_DEV_APP_ORIGIN: "https://aerovision-mvp.vercel.app" },
    { ...dev, MACHINIST_DEV_APP_ORIGIN: deployment + "/app" },
    { ...dev, MACHINIST_DEV_APP_ORIGIN: "https://aerovision-mvp-env-dev-mechavision.vercel.app" },
    { ...dev, MACHINIST_DEV_APP_ORIGIN: "https://example.com" },
    { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "dev", MACHINIST_DEV_APP_ORIGIN: deployment },
    { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "feature", MACHINIST_DEV_APP_ORIGIN: deployment },
  ]) {
    const result = await request(await loadConfig(env), shortOrigin + "/app/join?invite=fixture");
    assert.equal(result.status, 307);
    assert.equal(result.redirect, legacyOrigin + "/aerovision/register?invite=fixture");
  }
});
