import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import {
  getRedirectUrl,
  getRewrittenUrl,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server.js";
import { resolveBrandedProdAppOrigin } from "../lib/branded-prod-app.ts";
import { resolveBrandedProdBenchOrigin } from "../lib/branded-prod-bench.ts";

const prodBrandedOrigin = "https://machinist.co";
const wwwProdBrandedOrigin = "https://www.machinist.co";
const legacyProdOrigin = "https://mechanicalvisioncorp.com";
const deployment = "https://aerovision-fixture01-mechavision.vercel.app";
const prodEnv = { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" };
let configLoadCount = 0;

async function loadConfig(overrides) {
  const envNames = [
    "VERCEL_ENV",
    "VERCEL_TARGET_ENV",
    "MACHINIST_PROD_APP_ORIGIN",
    "MACHINIST_PROD_BENCH_ORIGIN",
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
  assert.equal(devShort.redirect, "https://dev.mechanicalvisioncorp.com/aerovision?from=dev");

  const nonApp = await request(config, `${prodBrandedOrigin}/application`);
  assert.equal(nonApp.redirect, null);
  assert.equal(nonApp.rewrite, null);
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
