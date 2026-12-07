const DEV_HOST = "dev.mechanicalvisioncorp.com";
const DEV_DEPLOYMENT_ORIGIN = /^https:\/\/aerovision-[a-z0-9]{9}-mechavision\.vercel\.app$/;

const CAPTURE_PATHS = [
  "/aerovision/api/devices/:path*",
  "/aerovision/api/mobile/:path*",
  "/aerovision/api/sessions/:id/pairing-code",
  "/aerovision/api/webhooks/livekit",
];

export function devCaptureIngressRewrites(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  if (env.VERCEL_TARGET_ENV !== "dev") return [];

  const origin = env.MACHINIST_DEV_CAPTURE_ORIGIN?.trim();
  if (!origin) return [];
  if (!DEV_DEPLOYMENT_ORIGIN.test(origin)) {
    throw new Error("MACHINIST_DEV_CAPTURE_ORIGIN must be an immutable AeroVision deployment origin");
  }

  return CAPTURE_PATHS.map((source) => ({
    source,
    has: [{ type: "host" as const, value: DEV_HOST }],
    destination: origin + source,
  }));
}
