const BRANDED_PROD_ORIGIN = "https://machinist.co";
export const BRANDED_PROD_WEB_ALIAS = "https://aerovision-branded-production-web-mechavision.vercel.app";
const LEGACY_CONSOLE_HOST = "console.mechanicalvisioncorp.com";
const IMMUTABLE_APP_ORIGIN = /^https:\/\/aerovision-[a-z0-9]{9,}-mechavision\.vercel\.app$/;

const LEGACY_WEB_REDIRECT_HOSTS = new Set([
  "mechanicalvisioncorp.com",
  "www.mechanicalvisioncorp.com",
  LEGACY_CONSOLE_HOST,
  "machinist.co",
  "www.machinist.co",
  "varnic.ai",
  "www.varnic.ai",
]);

const TRUSTED_LEGACY_CALLBACK_HOSTS = new Set([
  "mechanicalvisioncorp.com",
  "www.mechanicalvisioncorp.com",
  LEGACY_CONSOLE_HOST,
]);

function isProductionAppEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return env.VERCEL_ENV === "production" &&
    (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV === "production");
}

export function resolveBrandedProdAppOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (!isProductionAppEnvironment(env)) {
    return null;
  }
  if (env.MACHINIST_PROD_WEB_ALIAS_ENABLED?.trim() === "1") {
    // Moving the web alias is safe only when capture requests stay on their fixed build.
    if (!resolveBrandedProdCaptureOrigin(env)) {
      throw new Error("MACHINIST_PROD_WEB_ALIAS_ENABLED requires MACHINIST_PROD_CAPTURE_ORIGIN");
    }
    return BRANDED_PROD_WEB_ALIAS;
  }
  const configured = env.MACHINIST_PROD_APP_ORIGIN?.trim() ?? "";
  return IMMUTABLE_APP_ORIGIN.test(configured) ? configured : null;
}

export function resolveBrandedProdCaptureOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const configured = env.MACHINIST_PROD_CAPTURE_ORIGIN?.trim();
  if (!isProductionAppEnvironment(env) || !configured) {
    return null;
  }
  if (!IMMUTABLE_APP_ORIGIN.test(configured)) {
    throw new Error("MACHINIST_PROD_CAPTURE_ORIGIN must be an immutable production app origin");
  }
  return configured;
}

// Forward legacy Production browser pages only while /app has an active web
// destination, so rolling back to the legacy redirect cannot create a loop.
export function shouldRedirectLegacyWebToBrandedProdApp(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return (
    resolveBrandedProdAppOrigin(env) !== null &&
    env.MACHINIST_REDIRECT_LEGACY_WEB_TO_APP?.trim() === "1"
  );
}

// Translates a trusted legacy /aerovision or console.mechanicalvisioncorp.com
// login callbackUrl into its https://machinist.co/app equivalent so branded
// /app/login preserves the return destination instead of dropping back to /app/jobs.
export function translateLegacyCallbackUrlToBrandedProdApp(
  rawCallbackUrl: string | null | undefined,
  options?: { requestHost?: string | null },
): string | null {
  if (!rawCallbackUrl || /[\u0000-\u001f\u007f]/.test(rawCallbackUrl)) {
    return null;
  }
  const trimmed = rawCallbackUrl.trim();
  if (!trimmed || trimmed.includes("\\") || trimmed.startsWith("//")) {
    return null;
  }

  const normalizedRequestHost =
    options?.requestHost?.split(",")[0]?.trim().replace(/:\d+$/, "").toLowerCase() ?? "";
  const relativeBase =
    normalizedRequestHost === LEGACY_CONSOLE_HOST
      ? `https://${LEGACY_CONSOLE_HOST}`
      : "https://mechanicalvisioncorp.com";

  let parsed: URL;
  try {
    parsed = trimmed.startsWith("/")
      ? new URL(trimmed, relativeBase)
      : new URL(trimmed);
  } catch {
    return null;
  }

  // Validate the parsed URL unconditionally in both relative and absolute
  // branches so parser normalization can never smuggle an external origin.
  const parsedHost = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== "https:" ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    !TRUSTED_LEGACY_CALLBACK_HOSTS.has(parsedHost) ||
    parsed.pathname.includes("//")
  ) {
    return null;
  }

  const pathname = parsed.pathname;
  let translatedPath: string;
  if (pathname === "/aerovision" || pathname === "/aerovision/") {
    translatedPath = "/app";
  } else if (pathname.startsWith("/aerovision/")) {
    const suffix = pathname.slice("/aerovision/".length);
    const firstSegment = suffix.split("/", 1)[0].toLowerCase();
    if (
      firstSegment === "api" ||
      firstSegment === "_next" ||
      firstSegment === "login" ||
      firstSegment.includes("%")
    ) {
      return null;
    }
    if (suffix === "register" || suffix === "register/") {
      translatedPath = "/app/join";
    } else {
      translatedPath = `/app/${suffix}`;
    }
  } else if (parsedHost === LEGACY_CONSOLE_HOST) {
    if (pathname === "/") {
      translatedPath = "/app/console";
    } else {
      const suffix = pathname.slice(1);
      const firstSegment = suffix.split("/", 1)[0].toLowerCase();
      if (
        firstSegment === "api" ||
        firstSegment === "_next" ||
        firstSegment === "login" ||
        firstSegment === "control-room" ||
        firstSegment === "control-room-architecture.html" ||
        firstSegment === "pitch" ||
        firstSegment === "specs" ||
        firstSegment.includes("%")
      ) {
        return null;
      }
      if (suffix === "register" || suffix === "register/") {
        translatedPath = "/app/join";
      } else {
        translatedPath = `/app/${suffix}`;
      }
    }
  } else {
    return null;
  }

  const target = new URL(translatedPath, BRANDED_PROD_ORIGIN);
  target.search = parsed.search;
  target.hash = parsed.hash;
  return target.toString();
}

export function buildLegacyLoginRedirectUrl(
  requestUrl: URL,
  hostHeader: string | null | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): URL | null {
  if (!shouldRedirectLegacyWebToBrandedProdApp(env)) {
    return null;
  }

  const rawHost = (hostHeader ?? requestUrl.host).split(",")[0]?.trim() ?? "";
  const hostname = rawHost.replace(/:\d+$/, "").toLowerCase();
  if (!LEGACY_WEB_REDIRECT_HOSTS.has(hostname)) {
    return null;
  }

  const isLegacyAerovisionLogin =
    requestUrl.pathname === "/aerovision/login" ||
    requestUrl.pathname === "/aerovision/login/";
  const isLegacyConsoleLogin =
    hostname === LEGACY_CONSOLE_HOST &&
    (requestUrl.pathname === "/login" || requestUrl.pathname === "/login/");
  if (!isLegacyAerovisionLogin && !isLegacyConsoleLogin) {
    return null;
  }

  const target = new URL("/app/login", BRANDED_PROD_ORIGIN);
  requestUrl.searchParams.forEach((value, key) => {
    if (key === "callbackUrl") {
      const translated = translateLegacyCallbackUrlToBrandedProdApp(value, {
        requestHost: hostname,
      });
      target.searchParams.append(key, translated ?? value);
    } else {
      target.searchParams.append(key, value);
    }
  });
  return target;
}
