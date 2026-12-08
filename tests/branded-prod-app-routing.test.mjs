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
import {
  buildLegacyLoginRedirectUrl,
  resolveBrandedProdAppOrigin,
  shouldRedirectLegacyWebToBrandedProdApp,
  translateLegacyCallbackUrlToBrandedProdApp,
} from "../lib/branded-prod-app.ts";
import { resolveBrandedProdBenchOrigin } from "../lib/branded-prod-bench.ts";

const prodBrandedOrigin = "https://machinist.co";
const wwwProdBrandedOrigin = "https://www.machinist.co";
const legacyProdOrigin = "https://mechanicalvisioncorp.com";
const deployment = "https://aerovision-fixture01-mechavision.vercel.app";
const captureDeployment = "https://aerovision-fixture02-mechavision.vercel.app";
const webAlias = "https://aerovision-branded-production-web-mechavision.vercel.app";
const prodEnv = { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" };
let configLoadCount = 0;

async function loadConfig(overrides) {
  const envNames = [
    "VERCEL_ENV",
    "VERCEL_TARGET_ENV",
    "MACHINIST_PROD_APP_ORIGIN",
    "MACHINIST_PROD_BENCH_ORIGIN",
    "MACHINIST_PROD_CAPTURE_ORIGIN",
    "MACHINIST_PROD_WEB_ALIAS_ENABLED",
    "MACHINIST_REDIRECT_LEGACY_WEB_TO_APP",
  ];
  const prior = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  const apply = (env) => {
    for (const name of envNames) {
      if (env[name] === undefined) delete process.env[name];
      else process.env[name] = env[name];
    }
  };
  apply(overrides);
  try {
    const importedConfig = await import(`../next.config.ts?prodTest=${++configLoadCount}`);
    return importedConfig.default;
  } finally {
    apply(prior);
  }
}

async function request(nextConfig, url) {
  const response = await unstable_getResponseFromNextConfig({ nextConfig, url });
  return {
    status: response.status,
    redirect: getRedirectUrl(response),
    rewrite: getRewrittenUrl(response),
  };
}

test("machinist.co/app redirects cleanly to legacy Production when opt-in proxy is unset", async () => {
  const config = await loadConfig(prodEnv);
  for (const origin of [prodBrandedOrigin, wwwProdBrandedOrigin]) {
    for (const [source, target] of [
      ["/app?from=shortcut", "/aerovision?from=shortcut"],
      ["/app/join?invite=fixture-42&returnTo=%2Fjobs", "/aerovision/register?invite=fixture-42&returnTo=%2Fjobs"],
      ["/app/jobs?id=7", "/aerovision/jobs?id=7"],
      ["/app/reset-password?token=abc", "/aerovision/reset-password?token=abc"],
    ]) {
      const result = await request(config, origin + source);
      assert.equal(result.status, 307, origin + source);
      assert.equal(result.redirect, legacyProdOrigin + target, origin + source);
    }
  }

  for (const path of ["/", "/application"]) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, null, path);
  }
});

test("machinist.co/research pages: in place with the pinned app, else a redirect to the legacy origin", async () => {
  const legacy = await loadConfig(prodEnv);
  for (const origin of [prodBrandedOrigin, wwwProdBrandedOrigin]) {
    const result = await request(legacy, `${origin}/research/mechabench-minusone?from=share`);
    assert.equal(result.status, 307, origin);
    assert.equal(result.redirect, `${legacyProdOrigin}/aerovision/research/mechabench-minusone?from=share`, origin);
  }

  const activated = await loadConfig({ ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment });
  const inPlace = await request(activated, `${prodBrandedOrigin}/research/mechabench-minusone?from=share`);
  assert.equal(inPlace.redirect, null);
  assert.equal(inPlace.rewrite, `${deployment}/app/research/mechabench-minusone?from=share`);
  const www = await request(activated, `${wwwProdBrandedOrigin}/research/mechabench-minusone`);
  assert.equal(www.status, 307);
  assert.equal(www.redirect, `${prodBrandedOrigin}/research/mechabench-minusone`);

  // The bare /research path has no page in the app, so the gateway leaves it alone.
  for (const config of [legacy, activated]) {
    const bare = await request(config, `${prodBrandedOrigin}/research`);
    assert.equal(bare.redirect, null);
    assert.equal(bare.rewrite, null);
  }
});

test("activated Production /app proxies machinist.co/app and canonicalizes www.machinist.co/app", async () => {
  const config = await loadConfig({ ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment });
  const rewrites = await config.rewrites();
  const appRewrites = rewrites.beforeFiles.filter((rule) => rule.source === "/app" || rule.source === "/app/:path+");
  assert.deepEqual(
    appRewrites.map(({ source, destination }) => ({ source, destination })),
    [
      { source: "/app", destination: `${deployment}/app` },
      { source: "/app/:path+", destination: `${deployment}/app/:path*` },
    ],
  );

  for (const path of [
    "/app",
    "/app/join?invite=fixture-42&returnTo=%2Fjobs",
    "/app/api/auth/callback/google?state=fixture",
    "/app/_next/static/chunks/runtime.js",
  ]) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, deployment + path, path);
  }

  for (const path of ["/app", "/app/jobs?id=7"]) {
    const result = await request(config, wwwProdBrandedOrigin + path);
    assert.equal(result.status, 307, path);
    assert.equal(result.redirect, prodBrandedOrigin + path, path);
  }

  // Legacy Production and hosted-dev routes remain completely untouched.
  const legacyProd = await request(config, `${legacyProdOrigin}/aerovision/api/health`);
  assert.equal(legacyProd.redirect, null);
  assert.equal(legacyProd.rewrite, "https://aerovision-mvp.vercel.app/aerovision/api/health");

  const hostedDev = await request(config, "https://dev.mechanicalvisioncorp.com/aerovision/api/health");
  assert.equal(hostedDev.redirect, null);
  assert.equal(hostedDev.rewrite, "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/api/health");

  const devShort = await request(config, "https://dev.machinist.co/app?from=dev");
  assert.equal(devShort.status, 307);
  assert.equal(devShort.redirect, "https://dev.machinist.co/aerovision?from=dev");

  const nonApp = await request(config, `${prodBrandedOrigin}/application`);
  assert.equal(nonApp.redirect, null);
  assert.equal(nonApp.rewrite, null);
});

const capturePaths = [
  "/app/api/devices",
  "/app/api/devices/heartbeat",
  "/app/api/devices/evidence/multipart?fixture=cap%2F123",
  "/app/api/mobile",
  "/app/api/mobile/sessions/fixture-session",
  "/app/api/sessions/fixture-session/pairing-code",
  "/app/api/webhooks/livekit",
];
const ordinaryAppPaths = [
  "/app/jobs?view=live",
  "/app/api/auth/callback/google?state=fixture",
  "/app/api/devices-docs",
  "/app/api/sessions/fixture-session",
  "/app/api/sessions/fixture-session/pairing-code/extra",
  "/app/api/webhooks/livekit-other",
  "/app/report/api/devices",
];

test("the branded Production web alias leaves all capture requests pinned", async () => {
  const config = await loadConfig({
    ...prodEnv,
    MACHINIST_PROD_APP_ORIGIN: deployment,
    MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
    MACHINIST_PROD_WEB_ALIAS_ENABLED: "1",
  });
  for (const path of ["/app", "/app/_next/static/chunks/runtime.js", ...ordinaryAppPaths]) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, webAlias + path, path);
  }
  for (const path of capturePaths) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, captureDeployment + path, path);
  }
  assert.equal(
    (await request(config, wwwProdBrandedOrigin + capturePaths[1])).redirect,
    prodBrandedOrigin + capturePaths[1],
  );

  const health = await unstable_getResponseFromNextConfig({
    nextConfig: config,
    url: prodBrandedOrigin + "/app/api/health",
  });
  assert.equal(getRewrittenUrl(health), webAlias + "/app/api/health");
  assert.equal(health.headers.get("x-machinist-web-routing"), "alias");
  assert.equal(health.headers.get("x-machinist-capture-origin"), captureDeployment);
  for (const url of [
    wwwProdBrandedOrigin + "/app/api/health",
    legacyProdOrigin + "/aerovision/api/health",
    prodBrandedOrigin + "/app/api/devices/heartbeat",
  ]) {
    const result = await unstable_getResponseFromNextConfig({ nextConfig: config, url });
    assert.equal(result.headers.get("x-machinist-web-routing"), null, url);
    assert.equal(result.headers.get("x-machinist-capture-origin"), null, url);
  }
});

test("enabling the production web alias requires an immutable capture origin", async () => {
  const enabled = {
    ...prodEnv,
    MACHINIST_PROD_APP_ORIGIN: deployment,
    MACHINIST_PROD_WEB_ALIAS_ENABLED: "1",
  };
  await assert.rejects(loadConfig(enabled), /MACHINIST_PROD_WEB_ALIAS_ENABLED requires MACHINIST_PROD_CAPTURE_ORIGIN/);
  await assert.rejects(
    loadConfig({ ...enabled, MACHINIST_PROD_CAPTURE_ORIGIN: webAlias }),
    /MACHINIST_PROD_CAPTURE_ORIGIN must be an immutable production app origin/,
  );
  const config = await loadConfig({
    ...prodEnv,
    MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
    MACHINIST_PROD_WEB_ALIAS_ENABLED: "1",
  });
  assert.equal((await request(config, prodBrandedOrigin + "/app")).rewrite, webAlias + "/app");
});

test("a disabled or non-production alias preserves existing routing", async () => {
  const config = await loadConfig({
    ...prodEnv,
    MACHINIST_PROD_APP_ORIGIN: deployment,
    MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
    MACHINIST_PROD_WEB_ALIAS_ENABLED: "0",
  });
  assert.equal((await request(config, prodBrandedOrigin + "/app")).rewrite, deployment + "/app");
  const health = await unstable_getResponseFromNextConfig({
    nextConfig: config,
    url: prodBrandedOrigin + "/app/api/health",
  });
  assert.equal(health.headers.get("x-machinist-web-routing"), null);
  assert.equal(health.headers.get("x-machinist-capture-origin"), null);
  assert.equal(
    (await request(config, prodBrandedOrigin + capturePaths[1])).rewrite,
    captureDeployment + capturePaths[1],
  );
  for (const env of [
    { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" },
    { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "dev" },
  ]) {
    const outsideProduction = await loadConfig({
      ...env,
      MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
      MACHINIST_PROD_WEB_ALIAS_ENABLED: "1",
    });
    assert.equal((await request(outsideProduction, prodBrandedOrigin + "/app")).rewrite, null);
  }
});

test("pinning capture keeps canonical Production device traffic on one build across web releases", async () => {
  for (const webOrigin of [deployment, "https://aerovision-fixture03-mechavision.vercel.app"]) {
    const config = await loadConfig({
      ...prodEnv,
      MACHINIST_PROD_APP_ORIGIN: webOrigin,
      MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
    });
    for (const path of capturePaths) {
      const result = await request(config, prodBrandedOrigin + path);
      assert.equal(result.redirect, null, path);
      assert.equal(result.rewrite, captureDeployment + path, path);
    }
    for (const path of ordinaryAppPaths) {
      const result = await request(config, prodBrandedOrigin + path);
      assert.equal(result.redirect, null, path);
      assert.equal(result.rewrite, webOrigin + path, path);
    }
    const www = await request(config, wwwProdBrandedOrigin + capturePaths[1]);
    assert.equal(www.redirect, prodBrandedOrigin + capturePaths[1]);
    const spoofed = await request(config, "https://machinist.co.example" + capturePaths[1]);
    assert.equal(spoofed.rewrite, null);
    const dev = await request(config, "https://dev.machinist.co" + capturePaths[1]);
    assert.equal(dev.redirect, "https://dev.machinist.co/aerovision/api/devices/heartbeat");
    const legacy = await request(config, legacyProdOrigin + "/aerovision/api/webhooks/livekit");
    assert.equal(legacy.rewrite, "https://aerovision-mvp.vercel.app/aerovision/api/webhooks/livekit");
  }
});

test("the capture pin survives the web rollback redirect", async () => {
  const config = await loadConfig({
    ...prodEnv,
    MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment,
  });
  for (const path of capturePaths) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, captureDeployment + path, path);
  }
  for (const path of ordinaryAppPaths) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, legacyProdOrigin + path.replace("/app/", "/aerovision/"), path);
  }
});

test("the optional capture pin defaults off and ignores non-production settings", async () => {
  const config = await loadConfig({ ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment });
  for (const path of capturePaths) {
    assert.equal((await request(config, prodBrandedOrigin + path)).rewrite, deployment + path, path);
  }
  for (const env of [
    { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" },
    { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "dev" },
  ]) {
    const devConfig = await loadConfig({ ...env, MACHINIST_PROD_CAPTURE_ORIGIN: captureDeployment });
    const result = await request(devConfig, prodBrandedOrigin + capturePaths[1]);
    assert.equal(result.rewrite, null);
    assert.equal(result.redirect, legacyProdOrigin + "/aerovision/api/devices/heartbeat");
  }
});

test("an invalid nonblank Production capture pin rejects the build instead of routing to the web release", async () => {
  for (const origin of [
    "https://aerovision-mvp.vercel.app",
    captureDeployment + "/app",
    captureDeployment + "?next=1",
    "https://example.com",
  ]) {
    await assert.rejects(
      loadConfig({ ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment, MACHINIST_PROD_CAPTURE_ORIGIN: origin }),
      /MACHINIST_PROD_CAPTURE_ORIGIN must be an immutable production app origin/,
    );
  }
});

test("invalid destinations, non-production envs, and spoofed hosts never activate the prod proxy", async () => {
  for (const env of [
    { ...prodEnv, MACHINIST_PROD_APP_ORIGIN: "https://aerovision-mvp.vercel.app" },
    { ...prodEnv, MACHINIST_PROD_APP_ORIGIN: `${deployment}/app` },
    { ...prodEnv, MACHINIST_PROD_APP_ORIGIN: "https://example.com" },
    { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "dev", MACHINIST_PROD_APP_ORIGIN: deployment },
    { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "dev", MACHINIST_PROD_APP_ORIGIN: deployment },
  ]) {
    const config = await loadConfig(env);
    const result = await request(config, `${prodBrandedOrigin}/app/join?invite=fixture`);
    assert.equal(result.status, 307);
    assert.equal(result.redirect, `${legacyProdOrigin}/aerovision/register?invite=fixture`);
  }

  const active = await loadConfig({ ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment });
  for (const spoofed of ["machinistXco", "machinist.co.example"]) {
    const result = await request(active, `https://${spoofed}/app`);
    assert.equal(result.redirect, null, spoofed);
    assert.equal(result.rewrite, null, spoofed);
  }
});

test("third-party marketing scripts are suppressed in rendered layout whenever Production /app shares machinist.co", () => {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const source = readFileSync("app/layout.tsx", "utf8");
  const font = () => ({ variable: "fixture-font" });
  function Script() {}
  const noop = () => null;
  const imports = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/font/google": { Inter: font, Space_Grotesk: font },
    "next/script": Script,
    "@vercel/analytics/next": { Analytics: noop },
    "@/components/analytics-health-check": { AnalyticsHealthCheck: noop },
    "@/components/curtain-transition": { CurtainTransitionProvider: noop },
    "@/lib/branded-prod-app": { resolveBrandedProdAppOrigin },
    "@/lib/branded-prod-bench": { resolveBrandedProdBenchOrigin },
    "./globals.css": {},
  };
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  function renderedScripts(env) {
    const exportsObj = {};
    vm.runInNewContext(compiled, {
      exports: exportsObj,
      process: { env },
      URL,
      require(id) {
        assert.ok(Object.hasOwn(imports, id), `Unexpected layout import: ${id}`);
        return imports[id];
      },
    });
    const scripts = [];
    function walk(node) {
      if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (node?.props) {
        if (node.type === Script) {
          scripts.push(node.props.id ?? node.props.src);
        }
        walk(node.props.children);
      }
    }
    walk(exportsObj.default({ children: null }));
    return scripts;
  }

  const gtagSrc = "https://www.googletagmanager.com/gtag/js?id=G-ENBE6GFB86";
  assert.deepEqual(
    renderedScripts({ NODE_ENV: "production", ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment }),
    [],
  );
  assert.deepEqual(
    renderedScripts({ NODE_ENV: "production", ...prodEnv }),
    [gtagSrc, "gtag-init", "vtag-ai-js"],
  );
  assert.deepEqual(
    renderedScripts({
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      VERCEL_TARGET_ENV: "preview",
      MACHINIST_PROD_APP_ORIGIN: deployment,
    }),
    [gtagSrc, "gtag-init"],
  );
});

test("opt-in MACHINIST_REDIRECT_LEGACY_WEB_TO_APP=1 forwards legacy browser pages while preserving API, _next, static files, encoded paths, and dev", async () => {
  const config = await loadConfig({
    ...prodEnv,
    MACHINIST_PROD_APP_ORIGIN: deployment,
    MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "1",
  });

  // Browser pages (including employee console) on all 6 Production hosts forward directly to https://machinist.co/app (1 hop, reversible 307).
  for (const origin of [
    legacyProdOrigin,
    "https://www.mechanicalvisioncorp.com",
    prodBrandedOrigin,
    wwwProdBrandedOrigin,
    "https://varnic.ai",
    "https://www.varnic.ai",
  ]) {
    for (const [source, target] of [
      ["/aerovision", "/app"],
      ["/aerovision?from=bookmark", "/app?from=bookmark"],
      ["/aerovision/register?invite=fixture-42", "/app/join?invite=fixture-42"],
      ["/aerovision/jobs/42?tab=review", "/app/jobs/42?tab=review"],
      ["/aerovision/console", "/app/console"],
      ["/aerovision/console/orgs", "/app/console/orgs"],
      ["/aerovision/reset-password?token=abc", "/app/reset-password?token=abc"],
      ["/aerovision/api-docs", "/app/api-docs"],
    ]) {
      const result = await request(config, origin + source);
      assert.equal(result.status, 307, origin + source);
      assert.equal(result.redirect, prodBrandedOrigin + target, origin + source);
    }

    // /aerovision/login is intentionally NOT redirected statically so middleware.ts
    // can translate trusted legacy callbackUrl values in a single hop.
    const loginConfigResult = await request(
      config,
      `${origin}/aerovision/login?callbackUrl=${encodeURIComponent(`${legacyProdOrigin}/aerovision/console/sessions`)}`,
    );
    assert.equal(loginConfigResult.redirect, null, `${origin}/aerovision/login`);
  }

  // API, _next chunks, percent-encoded first segments, and public static files stay on legacy aerovision-mvp.vercel.app without redirecting.
  for (const path of [
    "/aerovision/api/health",
    "/aerovision/api/mobile/auth/providers",
    "/aerovision/api/devices/pairing/claim",
    "/aerovision/api/auth/callback/google?code=123",
    "/aerovision/_next/static/chunks/runtime.js",
    "/aerovision/%61pi/health",
    "/aerovision/%5Fnext/static/a.js",
    "/aerovision/favicon.ico",
    "/aerovision/hero-bg.webp",
    "/aerovision/form-templates/FAA_Form_8130-3.pdf",
  ]) {
    const result = await request(config, legacyProdOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, `https://aerovision-mvp.vercel.app${path}`, path);
  }

  // Non-legacy hosts hitting /aerovision/api/* still redirect to canonical mechanicalvisioncorp.com.
  const brandedApi = await request(config, `${prodBrandedOrigin}/aerovision/api/health`);
  assert.equal(brandedApi.status, 307);
  assert.equal(brandedApi.redirect, `${legacyProdOrigin}/aerovision/api/health`);

  // Hosted dev and dev.machinist.co remain completely untouched.
  const devJobs = await request(config, "https://dev.mechanicalvisioncorp.com/aerovision/jobs");
  assert.equal(devJobs.redirect, null);
  assert.equal(devJobs.rewrite, "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/jobs");

  // Legacy console.mechanicalvisioncorp.com browser pages forward directly to https://machinist.co/app (1 hop, reversible 307),
  // while API, _next chunks, encoded paths, static files, and /login (handled in middleware.ts) are preserved.
  const legacyConsoleOrigin = "https://console.mechanicalvisioncorp.com";
  for (const [source, target] of [
    ["/", "/app/console"],
    ["/?from=bookmark", "/app/console?from=bookmark"],
    ["/console", "/app/console"],
    ["/console/sessions?page=2", "/app/console/sessions?page=2"],
    ["/reliability", "/app/reliability"],
    ["/register?invite=fixture-42", "/app/join?invite=fixture-42"],
    ["/aerovision", "/app"],
    ["/aerovision/register?invite=fixture-42", "/app/join?invite=fixture-42"],
    ["/aerovision/console/orgs", "/app/console/orgs"],
  ]) {
    const result = await request(config, legacyConsoleOrigin + source);
    assert.equal(result.status, 307, legacyConsoleOrigin + source);
    assert.equal(result.redirect, prodBrandedOrigin + target, legacyConsoleOrigin + source);
  }

  for (const loginPath of ["/login", "/aerovision/login"]) {
    const loginResult = await request(
      config,
      `${legacyConsoleOrigin}${loginPath}?callbackUrl=${encodeURIComponent(`${legacyConsoleOrigin}/console/sessions`)}`,
    );
    assert.equal(loginResult.redirect, null, legacyConsoleOrigin + loginPath);
  }

  for (const [path, expectedRewrite] of [
    ["/api/health", "https://aerovision-mvp.vercel.app/aerovision/api/health"],
    ["/aerovision/api/health", "https://aerovision-mvp.vercel.app/aerovision/api/health"],
    ["/_next/static/chunks/runtime.js", "https://aerovision-mvp.vercel.app/aerovision/_next/static/chunks/runtime.js"],
    ["/aerovision/_next/static/chunks/runtime.js", "https://aerovision-mvp.vercel.app/aerovision/_next/static/chunks/runtime.js"],
    ["/%61pi/health", "https://aerovision-mvp.vercel.app/aerovision/%61pi/health"],
    ["/aerovision/%61pi/health", "https://aerovision-mvp.vercel.app/aerovision/%61pi/health"],
    ["/favicon.ico", "https://aerovision-mvp.vercel.app/aerovision/favicon.ico"],
  ]) {
    const result = await request(config, legacyConsoleOrigin + path);
    assert.equal(result.redirect, null, legacyConsoleOrigin + path);
    assert.equal(result.rewrite, expectedRewrite, legacyConsoleOrigin + path);
  }

  // Staff and specs paths on console.mechanicalvisioncorp.com must NOT redirect into /app/*.
  for (const reservedPath of ["/control-room", "/control-room/status", "/pitch", "/pitch/robots", "/specs"]) {
    const result = await request(config, legacyConsoleOrigin + reservedPath);
    assert.equal(result.redirect, null, legacyConsoleOrigin + reservedPath);
  }

  // Spoofed hostnames must never match the escaped host regexes.
  const spoofedLegacy = await request(config, "https://mechanicalvisioncorpXcom/aerovision/jobs");
  assert.equal(spoofedLegacy.redirect, null);

  for (const spoofedUrl of [
    "https://consoleXmechanicalvisioncorp.com/",
    "https://consoleXmechanicalvisioncorp.com/api/health",
  ]) {
    const spoofed = await request(config, spoofedUrl);
    assert.equal(spoofed.redirect, null, spoofedUrl);
    assert.equal(spoofed.rewrite, null, spoofedUrl);
  }
});

test("legacy web redirect fails closed whenever Production /app is inactive or env flag is invalid", async () => {
  for (const env of [
    { ...prodEnv, MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "1" },
    { ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment, MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "0" },
    { ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment, MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "true" },
    {
      VERCEL_ENV: "preview",
      VERCEL_TARGET_ENV: "dev",
      MACHINIST_PROD_APP_ORIGIN: deployment,
      MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "1",
    },
  ]) {
    assert.equal(shouldRedirectLegacyWebToBrandedProdApp(env), false);
    const config = await loadConfig(env);
    const legacyJobs = await request(config, `${legacyProdOrigin}/aerovision/jobs`);
    assert.equal(legacyJobs.redirect, null);
    assert.equal(legacyJobs.rewrite, "https://aerovision-mvp.vercel.app/aerovision/jobs");

    const consoleRoot = await request(config, "https://console.mechanicalvisioncorp.com/");
    assert.equal(consoleRoot.redirect, null);
    assert.equal(consoleRoot.rewrite, "https://aerovision-mvp.vercel.app/aerovision/console");
  }
});

test("middleware translates trusted legacy /aerovision/login callbacks to /app equivalents without gating customer login", async () => {
  const require = createRequire(import.meta.url);
  const ts = require("typescript");
  const middlewareSource = readFileSync("middleware.ts", "utf8");
  const compiledMiddleware = ts.transpileModule(middlewareSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const exportsObj = {};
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
      signInOriginFor: () => prodBrandedOrigin,
      STAFF_SIGN_IN_ORIGIN: prodBrandedOrigin,
      withPrivateHeaders: (res) => res,
    },
  };

  function runMiddlewareWithEnv(env, url, hostHeader) {
    const modExports = {};
    vm.runInNewContext(compiledMiddleware, {
      exports: modExports,
      process: { env },
      URL,
      require(id) {
        assert.ok(Object.hasOwn(imports, id), `Unexpected middleware import: ${id}`);
        return imports[id];
      },
    });
    Object.assign(exportsObj, modExports);
    const req = new NextRequest(url, hostHeader ? { headers: { host: hostHeader } } : undefined);
    return modExports.middleware(req);
  }

  // Translator unit checks (production legacy Sessions callback, query/hash preservation, untrusted rejection).
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp(
      "https://mechanicalvisioncorp.com/aerovision/console/sessions",
    ),
    "https://machinist.co/app/console/sessions",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp(
      "https://mechanicalvisioncorp.com/aerovision/jobs/42?tab=review#step-3",
    ),
    "https://machinist.co/app/jobs/42?tab=review#step-3",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("/aerovision/register?invite=fixture-42"),
    "https://machinist.co/app/join?invite=fixture-42",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("https://mechanicalvisioncorp.com/aerovision"),
    "https://machinist.co/app",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("https://console.mechanicalvisioncorp.com/"),
    "https://machinist.co/app/console",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp(
      "https://console.mechanicalvisioncorp.com/console/sessions?page=2#top",
    ),
    "https://machinist.co/app/console/sessions?page=2#top",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp(
      "https://console.mechanicalvisioncorp.com/aerovision/console/orgs",
    ),
    "https://machinist.co/app/console/orgs",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp(
      "https://console.mechanicalvisioncorp.com/register?invite=fixture-42",
    ),
    "https://machinist.co/app/join?invite=fixture-42",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("/", {
      requestHost: "console.mechanicalvisioncorp.com",
    }),
    "https://machinist.co/app/console",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("/console/sessions", {
      requestHost: "console.mechanicalvisioncorp.com",
    }),
    "https://machinist.co/app/console/sessions",
  );
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("/", {
      requestHost: "mechanicalvisioncorp.com",
    }),
    null,
  );
  for (const untrusted of [
    "https://evil.example/aerovision/jobs",
    "//evil.example/aerovision/jobs",
    "/\t/evil.example/aerovision/jobs",
    "/\n/evil.example/aerovision/jobs",
    "\t/aerovision/jobs",
    "/aerovision/jobs\r\n",
    "\nhttps://mechanicalvisioncorp.com/aerovision/jobs",
    "https://mechanicalvisioncorp.com/aerovision/jobs\t",
    "http://mechanicalvisioncorp.com/aerovision/jobs",
    "https://mechanicalvisioncorp.com:8443/aerovision/jobs",
    "https://user@mechanicalvisioncorp.com/aerovision/jobs",
    "https://mechanicalvisioncorp.com/aerovision/api/health",
    "https://mechanicalvisioncorp.com/aerovision//api/health",
    "/aerovision//_next/static/a.js",
    "https://mechanicalvisioncorp.com/aerovision/_next/static/a.js",
    "https://mechanicalvisioncorp.com/aerovision/%61pi/health",
    "https://console.mechanicalvisioncorp.com/api/health",
    "https://console.mechanicalvisioncorp.com/_next/static/a.js",
    "https://console.mechanicalvisioncorp.com/%61pi/health",
    "https://console.mechanicalvisioncorp.com/login",
    "https://console.mechanicalvisioncorp.com/aerovision/login",
    "https://mechanicalvisioncorp.com/aerovision/login",
    "https://console.mechanicalvisioncorp.com/control-room",
    "https://console.mechanicalvisioncorp.com/control-room-architecture.html",
    "https://console.mechanicalvisioncorp.com/pitch/robots",
    "/aerovision/login",
    "/aerovision\\evil",
  ]) {
    assert.equal(translateLegacyCallbackUrlToBrandedProdApp(untrusted), null, untrusted);
  }
  assert.equal(
    translateLegacyCallbackUrlToBrandedProdApp("/login", {
      requestHost: "console.mechanicalvisioncorp.com",
    }),
    null,
  );

  const activeEnv = {
    NODE_ENV: "production",
    ...prodEnv,
    MACHINIST_PROD_APP_ORIGIN: deployment,
    MACHINIST_REDIRECT_LEGACY_WEB_TO_APP: "1",
  };

  // Production-generated legacy login callback on mechanicalvisioncorp.com and machinist.co.
  for (const origin of [legacyProdOrigin, prodBrandedOrigin]) {
    const loginUrl =
      `${origin}/aerovision/login?callbackUrl=${encodeURIComponent(
        "https://mechanicalvisioncorp.com/aerovision/console/sessions",
      )}&error=SessionRequired`;
    const res = await runMiddlewareWithEnv(activeEnv, loginUrl, new URL(origin).host);
    assert.equal(res.status, 307, origin);
    const loc = new URL(res.headers.get("location") ?? "");
    assert.equal(`${loc.origin}${loc.pathname}`, "https://machinist.co/app/login");
    assert.equal(
      loc.searchParams.get("callbackUrl"),
      "https://machinist.co/app/console/sessions",
    );
    assert.equal(loc.searchParams.get("error"), "SessionRequired");
  }

  // Matcher must include /aerovision/login and /login.
  for (const matchedUrl of [
    "https://mechanicalvisioncorp.com/aerovision/login",
    "https://console.mechanicalvisioncorp.com/login",
    "https://console.mechanicalvisioncorp.com/aerovision/login",
  ]) {
    assert.equal(
      unstable_doesMiddlewareMatch({
        config: exportsObj.config,
        url: matchedUrl,
      }),
      true,
      matchedUrl,
    );
  }

  // Console host /login and /aerovision/login forward cleanly to https://machinist.co/app/login with translated callbackUrl.
  for (const [path, rawCallback, expectedCallback] of [
    ["/login", "https://console.mechanicalvisioncorp.com/", "https://machinist.co/app/console"],
    ["/login", "/console/sessions?page=2", "https://machinist.co/app/console/sessions?page=2"],
    [
      "/aerovision/login",
      "https://console.mechanicalvisioncorp.com/aerovision/console/orgs",
      "https://machinist.co/app/console/orgs",
    ],
  ]) {
    const res = await runMiddlewareWithEnv(
      activeEnv,
      `https://console.mechanicalvisioncorp.com${path}?callbackUrl=${encodeURIComponent(rawCallback)}`,
      "console.mechanicalvisioncorp.com",
    );
    assert.equal(res.status, 307, path);
    const loc = new URL(res.headers.get("location") ?? "");
    assert.equal(`${loc.origin}${loc.pathname}`, "https://machinist.co/app/login");
    assert.equal(loc.searchParams.get("callbackUrl"), expectedCallback);
  }

  // Non-console /login (including /login.json) never redirects and never hits the staff gate.
  for (const [host, path] of [
    ["machinist.co", "/login"],
    ["mechanicalvisioncorp.com", "/login"],
    ["dev.mechanicalvisioncorp.com", "/login"],
    ["console.mechanicalvisioncorp.com", "/login.json"],
    ["machinist.co", "/login.json"],
  ]) {
    const res = await runMiddlewareWithEnv(activeEnv, `https://${host}${path}`, host);
    assert.equal(res.status, 200, host + path);
    assert.equal(res.headers.get("x-middleware-next"), "1", host + path);
    assert.equal(res.headers.get("location"), null, host + path);
  }

  // Untrusted callbackUrl is NOT rewritten to machinist.co (stays rejected by branded /app/login).
  const untrustedRes = await runMiddlewareWithEnv(
    activeEnv,
    `${legacyProdOrigin}/aerovision/login?callbackUrl=${encodeURIComponent("https://evil.example/aerovision/jobs")}`,
    "mechanicalvisioncorp.com",
  );
  assert.equal(untrustedRes.status, 307);
  assert.equal(
    new URL(untrustedRes.headers.get("location") ?? "").searchParams.get("callbackUrl"),
    "https://evil.example/aerovision/jobs",
  );

  // Flag off -> passes straight through without redirecting or invoking the staff gate.
  const disabledRes = await runMiddlewareWithEnv(
    { NODE_ENV: "production", ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment },
    `${legacyProdOrigin}/aerovision/login?callbackUrl=%2Faerovision%2Fjobs`,
    "mechanicalvisioncorp.com",
  );
  assert.equal(disabledRes.status, 200);
  assert.equal(disabledRes.headers.get("x-middleware-next"), "1");
  assert.equal(disabledRes.headers.get("location"), null);

  // Matcher-expanded transport variants (e.g. /aerovision/login.json) never hit the staff gate.
  for (const env of [
    { NODE_ENV: "production", ...prodEnv, MACHINIST_PROD_APP_ORIGIN: deployment },
    activeEnv,
  ]) {
    const jsonVariant = await runMiddlewareWithEnv(
      env,
      `${legacyProdOrigin}/aerovision/login.json`,
      "mechanicalvisioncorp.com",
    );
    assert.equal(jsonVariant.status, 200);
    assert.equal(jsonVariant.headers.get("x-middleware-next"), "1");
    assert.equal(jsonVariant.headers.get("location"), null);
  }

  // Dev host never redirects and never hits the staff gate.
  for (const host of ["dev.mechanicalvisioncorp.com"]) {
    const res = await runMiddlewareWithEnv(
      activeEnv,
      `https://${host}/aerovision/login?callbackUrl=https%3A%2F%2F${host}%2Faerovision%2Fjobs`,
      host,
    );
    assert.equal(res.status, 200, host);
    assert.equal(res.headers.get("x-middleware-next"), "1", host);
    assert.equal(res.headers.get("location"), null, host);
  }
});
