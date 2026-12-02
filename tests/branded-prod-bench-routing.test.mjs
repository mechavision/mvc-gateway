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
const defaultBenchOrigin = "https://bench.mechanicalvisioncorp.com";
const vercelBenchOrigin = "https://mvc-bench.vercel.app";
const pinnedDeployment = "https://mvc-bench-fixture01-mechavision.vercel.app";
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
    const importedConfig = await import(`../next.config.ts?benchProdTest=${++configLoadCount}`);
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

test("machinist.co/bench redirects cleanly to bench.mechanicalvisioncorp.com when opt-in proxy is unset", async () => {
  const config = await loadConfig(prodEnv);
  for (const origin of [prodBrandedOrigin, wwwProdBrandedOrigin]) {
    for (const [source, target] of [
      ["/bench", "/"],
      ["/bench?from=shortcut", "/?from=shortcut"],
      ["/bench/workbench?section=electrical", "/workbench?section=electrical"],
      ["/bench/login", "/login"],
    ]) {
      const result = await request(config, origin + source);
      assert.equal(result.status, 307, origin + source);
      assert.equal(result.redirect, `${defaultBenchOrigin}${target}`, origin + source);
    }
  }

  for (const path of ["/", "/benchmark"]) {
    const result = await request(config, prodBrandedOrigin + path);
    assert.equal(result.redirect, null, path);
    assert.equal(result.rewrite, null, path);
  }
});

test("activated Production /bench proxies machinist.co/bench and canonicalizes www.machinist.co/bench", async () => {
  for (const originTarget of [pinnedDeployment, vercelBenchOrigin]) {
    const config = await loadConfig({ ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: originTarget });
    const rewrites = await config.rewrites();
    const benchRewrites = rewrites.beforeFiles.filter(
      (rule) => rule.source === "/bench" || rule.source === "/bench/:path+",
    );
    assert.deepEqual(
      benchRewrites.map(({ source, destination }) => ({ source, destination })),
      [
        { source: "/bench", destination: `${originTarget}/bench` },
        { source: "/bench/:path+", destination: `${originTarget}/bench/:path*` },
      ],
    );

    for (const path of [
      "/bench",
      "/bench/workbench?section=mechanical",
      "/bench/api/auth/callback/google?state=fixture",
      "/bench/_next/static/chunks/runtime.js",
    ]) {
      const result = await request(config, prodBrandedOrigin + path);
      assert.equal(result.redirect, null, path);
      assert.equal(result.rewrite, originTarget + path, path);
    }

    for (const path of ["/bench", "/bench/workbench?section=media_matching"]) {
      const result = await request(config, wwwProdBrandedOrigin + path);
      assert.equal(result.status, 307, path);
      assert.equal(result.redirect, prodBrandedOrigin + path, path);
    }

    const nonBench = await request(config, `${prodBrandedOrigin}/benchmark`);
    assert.equal(nonBench.redirect, null);
    assert.equal(nonBench.rewrite, null);
  }
});

test("invalid destinations, non-production envs, and spoofed hosts never activate the prod /bench proxy", async () => {
  for (const env of [
    { ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: "https://aerovision-mvp.vercel.app" },
    { ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: `${pinnedDeployment}/bench` },
    { ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: "https://example.com" },
    { VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "dev", MACHINIST_PROD_BENCH_ORIGIN: pinnedDeployment },
    { VERCEL_ENV: "production", VERCEL_TARGET_ENV: "dev", MACHINIST_PROD_BENCH_ORIGIN: pinnedDeployment },
  ]) {
    const config = await loadConfig(env);
    const result = await request(config, `${prodBrandedOrigin}/bench/workbench?section=electrical`);
    assert.equal(result.status, 307);
    assert.equal(result.redirect, `${defaultBenchOrigin}/workbench?section=electrical`);
  }

  const active = await loadConfig({ ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: pinnedDeployment });
  for (const spoofed of ["machinistXco", "machinist.co.example"]) {
    const result = await request(active, `https://${spoofed}/bench`);
    assert.equal(result.redirect, null, spoofed);
    assert.equal(result.rewrite, null, spoofed);
  }
});

test("third-party marketing scripts are suppressed in rendered layout whenever Production /bench shares machinist.co", () => {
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

  assert.deepEqual(
    renderedScripts({ NODE_ENV: "production", ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: pinnedDeployment }),
    [],
  );
  assert.deepEqual(
    renderedScripts({ NODE_ENV: "production", ...prodEnv, MACHINIST_PROD_BENCH_ORIGIN: vercelBenchOrigin }),
    [],
  );
});
