export function resolveBrandedProdAppOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const configured = env.MACHINIST_PROD_APP_ORIGIN?.trim() ?? "";
  return env.VERCEL_ENV === "production" &&
    (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV === "production") &&
    /^https:\/\/aerovision-[a-z0-9]{9,}-mechavision\.vercel\.app$/.test(configured)
    ? configured
    : null;
}
