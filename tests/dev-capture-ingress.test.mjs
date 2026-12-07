import assert from "node:assert/strict";
import test from "node:test";
import { devCaptureIngressRewrites } from "../lib/dev-capture-ingress.ts";

const origin = "https://aerovision-8j6rpco47-mechavision.vercel.app";

test("the custom dev environment can pin only its capture endpoints", () => {
  const rewrites = devCaptureIngressRewrites({
    VERCEL_TARGET_ENV: "dev",
    MACHINIST_DEV_CAPTURE_ORIGIN: origin,
  });
  assert.deepEqual(rewrites.map(({ source }) => source), [
    "/aerovision/api/devices/:path*",
    "/aerovision/api/mobile/:path*",
    "/aerovision/api/sessions/:id/pairing-code",
    "/aerovision/api/webhooks/livekit",
  ]);
  for (const { source, has, destination } of rewrites) {
    assert.deepEqual(has, [{ type: "host", value: "dev.mechanicalvisioncorp.com" }]);
    assert.equal(destination, origin + source);
  }
});

test("the pin is optional and applies to the custom dev environment only", () => {
  assert.deepEqual(devCaptureIngressRewrites({ VERCEL_TARGET_ENV: "dev" }), []);
  for (const target of [undefined, "preview", "production"]) {
    assert.deepEqual(devCaptureIngressRewrites({
      VERCEL_TARGET_ENV: target,
      MACHINIST_DEV_CAPTURE_ORIGIN: origin,
    }), []);
  }
});

test("rejects movable aliases, non-project origins and URLs containing paths", () => {
  for (const value of [
    "https://aerovision-mvp-env-dev-mechavision.vercel.app",
    "https://aerovision-mvp.vercel.app",
    "https://unrelated.example.com",
    origin + "/aerovision",
  ]) {
    assert.throws(() => devCaptureIngressRewrites({
      VERCEL_TARGET_ENV: "dev",
      MACHINIST_DEV_CAPTURE_ORIGIN: value,
    }), /immutable AeroVision deployment origin/);
  }
});
