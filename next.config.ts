import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import {
  resolveBrandedProdAppOrigin,
  resolveBrandedProdCaptureOrigin,
  shouldRedirectLegacyWebToBrandedProdApp,
} from "./lib/branded-prod-app.ts";
import { resolveBrandedProdBenchOrigin } from "./lib/branded-prod-bench.ts";

const brandedProdHost = [{ type: "host" as const, value: "machinist\\.co" }];
const wwwBrandedProdHost = [{ type: "host" as const, value: "www\\.machinist\\.co" }];
const legacyProdOrigin = "https://mechanicalvisioncorp.com";
const brandedProdOrigin = "https://machinist.co";
const defaultBenchOrigin = "https://bench.machinist.co";

// Opt-in fixed deployment for https://machinist.co/app in Production.
// Evaluated at build time; before setting MACHINIST_PROD_APP_ORIGIN, verify the
// exact deployment belongs to aerovision-mvp Production and serves /app/api/health
// directly (and that aerovision-mvp.vercel.app still serves /aerovision).
// For immediate rollback, promote the prior Production gateway deployment (or
// clear MACHINIST_PROD_APP_ORIGIN and redeploy to restore the 307 redirects).
const brandedProdAppOrigin = resolveBrandedProdAppOrigin(process.env);
const brandedProdCaptureOrigin = resolveBrandedProdCaptureOrigin(process.env);
const redirectLegacyWebToApp = shouldRedirectLegacyWebToBrandedProdApp(process.env);

// Keep capture on the pinned build if the web origin rolls back to /aerovision.
// Redirects run before rewrites, so the fallback must exclude the same API paths.
const webFallbackWithoutCapture =
  "/app/:segment((?!api/(?:devices|mobile)(?:/|$)|api/(?:sessions/[^/]+/pairing-code|webhooks/livekit)/?$)[^/]+)/:path*";

// Opt-in Production in-place proxy for https://machinist.co/bench.
// Evaluated at build time; before setting MACHINIST_PROD_BENCH_ORIGIN, deploy
// mvc-bench with BENCH_BASE_PATH=/bench (after migrating all Bench routes),
// register https://machinist.co/bench/api/auth/callback/google, and prefer a
// pinned immutable deployment URL during staged cutover so clearing
// MACHINIST_PROD_BENCH_ORIGIN rolls back cleanly to root-deployed
// https://bench.machinist.co. While unset, /bench and /bench/:path*
// redirect cleanly (307) to https://bench.machinist.co, which owns
// the registered Google OAuth callback.
const brandedProdBenchOrigin = resolveBrandedProdBenchOrigin(process.env);

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN ?? process.env.SENTRY_DSN ?? "",
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  async headers() {
    const headers = [];
    if (brandedProdAppOrigin) {
      headers.push({ key: "X-Machinist-Web-Origin", value: brandedProdAppOrigin });
    }
    if (brandedProdCaptureOrigin) {
      headers.push({ key: "X-Machinist-Capture-Origin", value: brandedProdCaptureOrigin });
    }
    // This local static route works on generated deployment URLs and public domains.
    return headers.length ? [{ source: "/icon.svg", headers }] : [];
  },
  async redirects() {
    const devHost = [{ type: "host" as const, value: "dev\\.machinist\\.co\\.?" }];
    const brandedDevOrigin = "https://dev.machinist.co";

    return [
      // Handle dev.machinist.co /app* shortcuts here so they land directly on
      // hosted dev (/aerovision*) on dev.machinist.co without bouncing through
      // dev.mechanicalvisioncorp.com or falling through to Production rewrites.
      // The dev.machinist.co root ("/") shortcut lives in middleware.ts so
      // OPTIONS / returns 204 instead of 307-redirecting into a streaming HTML
      // response during browser preflight probes.
      {
        source: "/app",
        has: devHost,
        destination: `${brandedDevOrigin}/aerovision`,
        permanent: false,
      },
      {
        source: "/app/join",
        has: devHost,
        destination: `${brandedDevOrigin}/aerovision/register`,
        permanent: false,
      },
      {
        source: "/app/:path*",
        has: devHost,
        destination: `${brandedDevOrigin}/aerovision/:path*`,
        permanent: false,
      },
      // machinist.co/app either proxies to the pinned Production /app deployment
      // (when MACHINIST_PROD_APP_ORIGIN is set) or redirects cleanly to the
      // legacy Production /aerovision origin so /app never 404s.
      ...(brandedProdAppOrigin
        ? [
            {
              source: "/app",
              has: wwwBrandedProdHost,
              destination: `${brandedProdOrigin}/app`,
              permanent: false,
            },
            {
              source: "/app/:path*",
              has: wwwBrandedProdHost,
              destination: `${brandedProdOrigin}/app/:path*`,
              permanent: false,
            },
          ]
        : [brandedProdHost, wwwBrandedProdHost].flatMap((host) => [
            {
              source: "/app",
              has: host,
              destination: `${legacyProdOrigin}/aerovision`,
              permanent: false,
            },
            {
              source: "/app/join",
              has: host,
              destination: `${legacyProdOrigin}/aerovision/register`,
              permanent: false,
            },
            {
              has: host,
              ...(brandedProdCaptureOrigin && host === brandedProdHost
                ? {
                    source: webFallbackWithoutCapture,
                    destination: `${legacyProdOrigin}/aerovision/:segment/:path*`,
                  }
                : {
                    source: "/app/:path*",
                    destination: `${legacyProdOrigin}/aerovision/:path*`,
                  }),
              permanent: false,
            },
          ])),
      // machinist.co/bench either proxies in-place to the BENCH_BASE_PATH=/bench
      // Production deployment (when MACHINIST_PROD_BENCH_ORIGIN is set) or
      // redirects cleanly (307) to https://bench.machinist.co so
      // /bench and Google OAuth work immediately without breaking Bench assets.
      ...(brandedProdBenchOrigin
        ? [
            {
              source: "/bench",
              has: wwwBrandedProdHost,
              destination: `${brandedProdOrigin}/bench`,
              permanent: false,
            },
            {
              source: "/bench/:path*",
              has: wwwBrandedProdHost,
              destination: `${brandedProdOrigin}/bench/:path*`,
              permanent: false,
            },
          ]
        : [brandedProdHost, wwwBrandedProdHost].flatMap((host) => [
            {
              source: "/bench",
              has: host,
              destination: defaultBenchOrigin,
              permanent: false,
            },
            {
              source: "/bench/:path*",
              has: host,
              destination: `${defaultBenchOrigin}/:path*`,
              permanent: false,
            },
          ])),
      // machinist.co/research/<page> shows Machinist Research pages that live in
      // the product app (for example /research/mechabench-minusone, staff-only
      // there). With the pinned /app deployment, machinist.co serves them in place
      // (see the rewrites) and www.machinist.co goes to machinist.co. Without it,
      // they redirect to the legacy origin, where the app's sign-in cookie lives.
      ...(brandedProdAppOrigin
        ? [
            {
              source: "/research/:path+",
              has: wwwBrandedProdHost,
              destination: `${brandedProdOrigin}/research/:path+`,
              permanent: false,
            },
          ]
        : [brandedProdHost, wwwBrandedProdHost].map((host) => ({
            source: "/research/:path+",
            has: host,
            destination: `${legacyProdOrigin}/aerovision/research/:path+`,
            permanent: false,
          }))),
      // Keep the standalone control-room deployment focused on the internal page
      // without changing the public homepage on machinist.co.
      {
        source: "/",
        has: [{ type: "host", value: "jake-control-room.vercel.app" }],
        destination: "/control-room",
        permanent: false,
      },
      {
        source: "/",
        has: [{ type: "host", value: "control.jakesalomon.net" }],
        destination: "/control-room",
        permanent: false,
      },
      // The Varnic deck variant was removed for Demo Day; keep previously shared
      // /pitch/varnic links (often with ?team=...) working by sending them to the
      // main MVC deck. Query strings are preserved automatically.
      {
        source: "/pitch/varnic",
        destination: "/pitch",
        permanent: false,
      },
      {
        source: "/pitch/varnic/:path*",
        destination: "/pitch",
        permanent: false,
      },
      // Field Notes are archived while the site is a Coming Soon page
      // (Jake, 2026-10-21). Send old links home. Temporary so they can come back.
      {
        source: "/field-notes",
        destination: "/",
        permanent: false,
      },
      {
        source: "/field-notes/:path*",
        destination: "/",
        permanent: false,
      },
      // Short shareable link for the robotics deck (Jake, 2026-10-20). Redirects
      // instead of rewrites because the deck is built with /pitch as its
      // basePath. Temporary so the target can move as the deck iterates.
      {
        source: "/robots",
        destination: "/pitch/robots",
        permanent: false,
      },
      {
        source: "/robots/:path*",
        destination: "/pitch/robots",
        permanent: false,
      },
      // Short shareable link for the Foundation Model deck (Jake, 2026-11-03).
      // Staff-only like the other decks: the /pitch matcher in middleware.ts
      // gates the target.
      {
        source: "/foundation",
        destination: "/pitch/foundation",
        permanent: false,
      },
      // Short shareable link for the Inspection deck (Jake, 2026-11-15).
      // Staff-only: the /pitch matcher in middleware.ts gates the target.
      {
        source: "/inspection",
        destination: "/pitch/inspection",
        permanent: false,
      },
      // Short shareable link to book a call with the founders (Jake, 2026-10-27).
      // Public on purpose. Temporary so the booking page can change.
      {
        source: "/founders",
        destination:
          "https://calendar.google.com/calendar/u/0/appointments/schedules/AcZssZ2KpYggMcCNLa84TJNyA6FOewd8B5lnYcb3BFa-C2XqBEcWT_ZquDMpoSZGJjuS0g5wop7PNLot",
        permanent: false,
      },
      // Old vanity path for the no-logos deck. Its separate Vercel project is
      // gone (404 on 2026-10-22), so send it to the same deck on the main deck
      // app, which is behind staff sign-in.
      {
        source: "/pitch-no-logos",
        destination: "/pitch/no-logos",
        permanent: false,
      },
      {
        source: "/pitch-no-logos/:path*",
        destination: "/pitch/no-logos",
        permanent: false,
      },
      // Opt-in Step 4 cutover: once machinist.co/app uses direct OAuth, setting
      // MACHINIST_REDIRECT_LEGACY_WEB_TO_APP=1 forwards legacy /aerovision
      // browser pages (including /aerovision/console, which shares /app/login)
      // to https://machinist.co/app with a reversible 307 while keeping
      // /aerovision/api/* (mobile/glasses/crons/worker/OAuth), /aerovision/_next/*
      // (in-flight tab chunks), percent-encoded first segments (e.g. %61pi), and
      // static public files (e.g. .ico/.webp/.pdf) on the legacy backend.
      // /aerovision/login is handled in middleware.ts so trusted legacy callbackUrl
      // values (e.g. /aerovision/console/sessions) are translated to /app equivalents.
      ...(redirectLegacyWebToApp
        ? [
            ...[
              "mechanicalvisioncorp\\.com",
              "www\\.mechanicalvisioncorp\\.com",
              "machinist\\.co",
              "www\\.machinist\\.co",
              "varnic\\.ai",
              "www\\.varnic\\.ai",
            ].flatMap((host) => [
              {
                source: "/aerovision",
                has: [{ type: "host" as const, value: host }],
                destination: `${brandedProdOrigin}/app`,
                permanent: false,
              },
              {
                source: "/aerovision/register",
                has: [{ type: "host" as const, value: host }],
                destination: `${brandedProdOrigin}/app/join`,
                permanent: false,
              },
              {
                source:
                  "/aerovision/:path((?!api(?:/|$)|_next(?:/|$)|login(?:/?$)|[^/]*%|.*\\.[a-zA-Z0-9]{1,16}$).+)",
                has: [{ type: "host" as const, value: host }],
                destination: `${brandedProdOrigin}/app/:path`,
                permanent: false,
              },
            ]),
            // Forward legacy console.mechanicalvisioncorp.com browser pages to
            // https://machinist.co/app/console (and matching /app/* routes) while
            // keeping /api/*, /_next/*, encoded paths, and static files on the
            // legacy backend and handing /login & /aerovision/login to middleware.ts.
            {
              source: "/",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app/console`,
              permanent: false,
            },
            {
              source: "/aerovision",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app`,
              permanent: false,
            },
            {
              source: "/register",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app/join`,
              permanent: false,
            },
            {
              source: "/aerovision/register",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app/join`,
              permanent: false,
            },
            {
              source:
                "/aerovision/:path((?!api(?:/|$)|_next(?:/|$)|login(?:/?$)|[^/]*%|.*\\.[a-zA-Z0-9]{1,16}$).+)",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app/:path`,
              permanent: false,
            },
            {
              source:
                "/:path((?!aerovision(?:/|$)|api(?:/|$)|_next(?:/|$)|login(?:/?$)|control-room(?:/|$)|pitch(?:/|$)|specs(?:/|$)|[^/]*%|.*\\.[a-zA-Z0-9]{1,16}$).+)",
              has: [{ type: "host" as const, value: "console\\.mechanicalvisioncorp\\.com" }],
              destination: `${brandedProdOrigin}/app/:path`,
              permanent: false,
            },
          ]
        : []),
      // machinist.co is the public site. The AeroVision product app stays on
      // mechanicalvisioncorp.com/aerovision because its Auth.js URL, Google OAuth
      // callback, S3 CORS origin, and device clients are pinned there. Product
      // paths on the other hosts go back to it, and everything else on
      // mechanicalvisioncorp.com and varnic.ai moves to the same path on
      // machinist.co. Temporary (307) for now so the switch stays reversible.
      ...["machinist.co", "www.machinist.co", "varnic.ai", "www.varnic.ai"].flatMap(
        (host) => [
          {
            source: "/aerovision",
            has: [{ type: "host" as const, value: host }],
            destination: "https://mechanicalvisioncorp.com/aerovision",
            permanent: false,
          },
          {
            source: redirectLegacyWebToApp
              ? "/aerovision/:path((?!login(?:/?$)).*)"
              : "/aerovision/:path*",
            has: [{ type: "host" as const, value: host }],
            destination: redirectLegacyWebToApp
              ? "https://mechanicalvisioncorp.com/aerovision/:path"
              : "https://mechanicalvisioncorp.com/aerovision/:path*",
            permanent: false,
          },
        ],
      ),
      ...[
        "mechanicalvisioncorp.com",
        "www.mechanicalvisioncorp.com",
        "varnic.ai",
        "www.varnic.ai",
      ].map((host) => ({
        source: "/:path((?!aerovision(?:/|$)).*)",
        has: [{ type: "host" as const, value: host }],
        destination: "https://machinist.co/:path",
        permanent: false,
      })),
      // Redirect mechavisioncorp.com → machinist.co
      {
        source: "/:path*",
        has: [{ type: "host", value: "mechavisioncorp.com" }],
        destination: "https://machinist.co/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.mechavisioncorp.com" }],
        destination: "https://machinist.co/:path*",
        permanent: true,
      },
      // Redirect mechanicalvision.ai → machinist.co
      {
        source: "/:path*",
        has: [{ type: "host", value: "mechanicalvision.ai" }],
        destination: "https://machinist.co/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.mechanicalvision.ai" }],
        destination: "https://machinist.co/:path*",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return {
      // beforeFiles rewrites run before Next.js checks its own routes,
      // ensuring /aerovision/* and /pitch/* are proxied to the sub-apps
      beforeFiles: [
        {
          source: "/",
          has: [{ type: "host", value: "console\\.mechanicalvisioncorp\\.com" }],
          destination:
            "https://aerovision-mvp.vercel.app/aerovision/console",
        },
        {
          source: "/aerovision/:path*",
          has: [{ type: "host", value: "console\\.mechanicalvisioncorp\\.com" }],
          destination:
            "https://aerovision-mvp.vercel.app/aerovision/:path*",
        },
        {
          source: "/:path*",
          has: [{ type: "host", value: "console\\.mechanicalvisioncorp\\.com" }],
          destination:
            "https://aerovision-mvp.vercel.app/aerovision/:path*",
        },
        // Hosted dev must never proxy to Production. These rules intentionally
        // precede the unscoped Production rewrites below. Trailing optional dot
        // prevents FQDN forms (dev.machinist.co.) from falling through to Production.
        {
          source: "/aerovision",
          has: [{ type: "host", value: "dev\\.machinist\\.co\\.?" }],
          destination:
            "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision",
        },
        {
          source: "/aerovision/:path*",
          has: [{ type: "host", value: "dev\\.machinist\\.co\\.?" }],
          destination:
            "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/:path*",
        },
        // dev.machinist.co/research/<page> serves the hosted-dev app's research
        // pages in place, so the address stays /research/<page>. The page loads
        // its scripts and files from /aerovision, which the rules above proxy.
        {
          source: "/research/:path+",
          has: [{ type: "host", value: "dev\\.machinist\\.co\\.?" }],
          destination:
            "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/research/:path+",
        },
        {
          source: "/pitch",
          has: [{ type: "host", value: "dev\\.machinist\\.co\\.?" }],
          destination:
            "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch",
        },
        {
          source: "/pitch/:path*",
          has: [{ type: "host", value: "dev\\.machinist\\.co\\.?" }],
          destination:
            "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch/:path*",
        },
        {
          source: "/aerovision",
          has: [{ type: "host", value: "dev.mechanicalvisioncorp.com" }],
          destination:
            "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision",
        },
        {
          source: "/aerovision/:path*",
          has: [{ type: "host", value: "dev.mechanicalvisioncorp.com" }],
          destination:
            "https://aerovision-mvp-env-dev-mechavision.vercel.app/aerovision/:path*",
        },
        {
          source: "/pitch",
          has: [{ type: "host", value: "dev.mechanicalvisioncorp.com" }],
          destination:
            "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch",
        },
        {
          source: "/pitch/:path*",
          has: [{ type: "host", value: "dev.mechanicalvisioncorp.com" }],
          destination:
            "https://aerovision-seed-deck-env-dev-mechavision.vercel.app/pitch/:path*",
        },
        ...(brandedProdCaptureOrigin
          ? [
              "/app/api/devices/:path*",
              "/app/api/mobile/:path*",
              "/app/api/sessions/:id/pairing-code",
              "/app/api/webhooks/livekit",
            ].map((source) => ({
              source,
              has: brandedProdHost,
              destination: `${brandedProdCaptureOrigin}${source}`,
            }))
          : []),
        ...(brandedProdAppOrigin
          ? [
              {
                source: "/app",
                has: brandedProdHost,
                destination: `${brandedProdAppOrigin}/app`,
              },
              {
                source: "/app/:path+",
                has: brandedProdHost,
                destination: `${brandedProdAppOrigin}/app/:path*`,
              },
              // Research pages in place at machinist.co/research/<page>; their
              // scripts and files load from /app, proxied by the rules above.
              {
                source: "/research/:path+",
                has: brandedProdHost,
                destination: `${brandedProdAppOrigin}/app/research/:path+`,
              },
            ]
          : []),
        ...(brandedProdBenchOrigin
          ? [
              {
                source: "/bench",
                has: brandedProdHost,
                destination: `${brandedProdBenchOrigin}/bench`,
              },
              {
                source: "/bench/:path+",
                has: brandedProdHost,
                destination: `${brandedProdBenchOrigin}/bench/:path*`,
              },
            ]
          : []),
        {
          source: "/aerovision",
          destination:
            "https://aerovision-mvp.vercel.app/aerovision",
        },
        {
          source: "/aerovision/:path*",
          destination:
            "https://aerovision-mvp.vercel.app/aerovision/:path*",
        },
        {
          source: "/pitch",
          destination:
            "https://aerovision-seed-deck.vercel.app/pitch",
        },
        {
          source: "/pitch/:path*",
          destination:
            "https://aerovision-seed-deck.vercel.app/pitch/:path*",
        },
        // Backward-compatible media paths for an earlier /specs page version
        // whose video and poster URLs resolved relative to the root domain.
        {
          source: "/demo-v2.mp4",
          destination:
            "https://aerovision-specs-site.vercel.app/demo-v2.mp4",
        },
        {
          source: "/demo-v3.mp4",
          destination:
            "https://aerovision-specs-site.vercel.app/demo-v3.mp4",
        },
        {
          source: "/poster-v2.jpg",
          destination:
            "https://aerovision-specs-site.vercel.app/poster-v2.jpg",
        },
        {
          source: "/poster-v3.jpg",
          destination:
            "https://aerovision-specs-site.vercel.app/specs/poster-v3.jpg",
        },
        {
          source: "/specs",
          destination:
            "https://aerovision-specs-site.vercel.app/specs",
        },
        {
          source: "/specs/:path*",
          destination:
            "https://aerovision-specs-site.vercel.app/specs/:path*",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  widenClientFileUpload: true,
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
});
