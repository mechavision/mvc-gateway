const BRANDED_PROD_ORIGIN = "https://machinist.co";
const IMMUTABLE_APP_ORIGIN = /^https:\/\/aerovision-[a-z0-9]{9,}-mechavision\.vercel\.app$/;

const LEGACY_WEB_REDIRECT_HOSTS = new Set([
  "mechanicalvisioncorp.com",
  "www.mechanicalvisioncorp.com",
  "machinist.co",
  "www.machinist.co",
  "varnic.ai",
  "www.varnic.ai",
]);

const TRUSTED_LEGACY_CALLBACK_HOSTS = new Set([
  "mechanicalvisioncorp.com",
  "www.mechanicalvisioncorp.com",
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
  const configured = env.MACHINIST_PROD_APP_ORIGIN?.trim() ?? "";
  return isProductionAppEnvironment(env) && IMMUTABLE_APP_ORIGIN.test(configured)
    ? configured
    : null;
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

// Opt-in switch to forward legacy Production browser pages on /aerovision to
// https://machinist.co/app. Strictly requires an active MACHINIST_PROD_APP_ORIGIN
// so disabling or rolling back /app can never create a redirect loop.
export function shouldRedirectLegacyWebToBrandedProdApp(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return (
    resolveBrandedProdAppOrigin(env) !== null &&
    env.MACHINIST_REDIRECT_LEGACY_WEB_TO_APP?.trim() === "1"
  );
}

// Translates a trusted legacy /aerovision login callbackUrl into its
// https://machinist.co/app equivalent so branded /app/login preserves the
// return destination instead of dropping back to /app/jobs.
export function translateLegacyCallbackUrlToBrandedProdApp(
  rawCallbackUrl: string | null | undefined,
): string | null {
  if (!rawCallbackUrl || /[\u0000-\u001f\u007f]/.test(rawCallbackUrl)) {
    return null;
  }
  const trimmed = rawCallbackUrl.trim();
  if (!trimmed || trimmed.includes("\\") || trimmed.startsWith("//")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = trimmed.startsWith("/")
      ? new URL(trimmed, "https://mechanicalvisioncorp.com")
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
      firstSegment === "console" ||
      firstSegment.includes("%")
    ) {
      return null;
    }
    if (suffix === "register" || suffix === "register/") {
      translatedPath = "/app/join";
    } else {
      translatedPath = `/app/${suffix}`;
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
  if (!isLegacyAerovisionLogin) {
    return null;
  }

  const target = new URL("/app/login", BRANDED_PROD_ORIGIN);
  requestUrl.searchParams.forEach((value, key) => {
    if (key === "callbackUrl") {
      const translated = translateLegacyCallbackUrlToBrandedProdApp(value);
      target.searchParams.append(key, translated ?? value);
    } else {
      target.searchParams.append(key, value);
    }
  });
  return target;
}
