import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import {
  getRedirectUrl,
  getRewrittenUrl,
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server.js";
import { NextRequest } from "next/server.js";
import { buildLegacyLoginRedirectUrl } from "../lib/branded-prod-app.ts";
import nextConfig from "../next.config.ts";

const shortOrigin = "https://dev.machinist.co";
const hostedDevOrigin = "https://dev.mechanicalvisioncorp.com";

function route(url) {
  return unstable_getResponseFromNextConfig({ url, nextConfig });
}

function loadMiddleware() {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const source = readFileSync("middleware.ts", "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const modExports = {};
  const nextServer = require("next/server");
  const imports = {
    "next/server": nextServer,
    "@/lib/branded-prod-app": { buildLegacyLoginRedirectUrl },
    "@/lib/staff-session": {
      readStaffSession: async () => null,
      STAFF_SESSION_COOKIE: "mvc-staff-session",
    },
    "@/lib/staff-auth": {
      getStaffSessionSecret: () => "fixture-secret",
      signInOriginFor: () => "https://machinist.co",
      STAFF_SIGN_IN_ORIGIN: "https://machinist.co",
      withPrivateHeaders: (res) => res,
    },
  };

  vm.runInNewContext(compiled, {
    exports: modExports,
    process: { env: { NODE_ENV: "production" } },
    URL,
    require(id) {
      assert.ok(Object.hasOwn(imports, id), `Unexpected middleware import: ${id}`);
      return imports[id];
    },
  });

  return modExports;
}

test("dev.machinist.co /app shortcuts stay on dev.machinist.co and keep query parameters", async () => {
  for (const [path, destination] of [
    ["/app?from=shortcut", "/aerovision?from=shortcut"],
    ["/app/join?invite=fixture-42&returnTo=%2Fjobs", "/aerovision/register?invite=fixture-42&returnTo=%2Fjobs"],
    ["/app/jobs/42?tab=review", "/aerovision/jobs/42?tab=review"],
  ]) {
    const response = await route(shortOrigin + path);
    assert.equal(response.status, 307, path);
    assert.equal(getRedirectUrl(response), shortOrigin + destination, path);
  }

  // Root "/" is handled in middleware so OPTIONS / returns 204 instead of 307.
  const rootConfigResponse = await route(`${shortOrigin}/`);
  assert.equal(getRedirectUrl(rootConfigResponse), null);
});

test("dev.machinist.co/research pages are served in place from hosted dev", async () => {
  for (const origin of [shortOrigin, "https://dev.machinist.co."]) {
    const response = await route(`${origin}/research/mechabench-minusone?from=share`);
    assert.equal(getRedirectUrl(response), null, origin);
    assert.equal(
      getRewrittenUrl(response),
      "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/research/mechabench-minusone?from=share",
      origin,
    );
  }
  assert.equal(getRewrittenUrl(await route(`${shortOrigin}/research`)), null);
});

test("middleware redirects GET / on dev.machinist.co to /aerovision and answers OPTIONS / with 204", async () => {
  const { middleware, config } = loadMiddleware();
  assert.equal(
    unstable_doesMiddlewareMatch({ config, url: `${shortOrigin}/` }),
    true,
  );

  for (const [url, host, expectedLocation] of [
    [`${shortOrigin}/`, "dev.machinist.co", `${shortOrigin}/aerovision`],
    [
      `${shortOrigin}/?from=bookmark`,
      "dev.machinist.co",
      `${shortOrigin}/aerovision?from=bookmark`,
    ],
    ["https://dev.machinist.co./", "dev.machinist.co.", `${shortOrigin}/aerovision`],
  ]) {
    const res = await middleware(new NextRequest(url, { headers: { host } }));
    assert.equal(res.status, 307, url);
    assert.equal(res.headers.get("location"), expectedLocation, url);
  }

  for (const [url, host] of [
    [`${shortOrigin}/`, "dev.machinist.co"],
    ["https://dev.machinist.co./", "dev.machinist.co."],
  ]) {
    const res = await middleware(
      new NextRequest(url, { method: "OPTIONS", headers: { host } }),
    );
    assert.equal(res.status, 204, `OPTIONS ${url}`);
    assert.equal(res.headers.get("location"), null, `OPTIONS ${url}`);
  }

  // Non-dev hosts and matcher-expanded /index variants pass straight through without hitting the staff gate.
  for (const [url, host] of [
    ["https://machinist.co/", "machinist.co"],
    ["https://machinist.co/index", "machinist.co"],
    ["https://machinist.co/index.json", "machinist.co"],
    ["https://mechanicalvisioncorp.com/", "mechanicalvisioncorp.com"],
    ["https://dev.mechanicalvisioncorp.com/", "dev.mechanicalvisioncorp.com"],
    ["https://dev.machinist.co/index", "dev.machinist.co"],
    ["https://dev.machinist.co/index.json", "dev.machinist.co"],
  ]) {
    const res = await middleware(new NextRequest(url, { headers: { host } }));
    assert.equal(res.status, 200, url);
    assert.equal(res.headers.get("x-middleware-next"), "1", url);
    assert.equal(res.headers.get("location"), null, url);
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
