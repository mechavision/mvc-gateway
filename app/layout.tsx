import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import { AnalyticsHealthCheck } from "@/components/analytics-health-check";
import { CurtainTransitionProvider } from "@/components/curtain-transition";
import { resolveBrandedProdAppOrigin } from "@/lib/branded-prod-app";
import { resolveBrandedProdBenchOrigin } from "@/lib/branded-prod-bench";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

// Display font for headlines — geometric, industrial, techy
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

const isVercelProduction = process.env.VERCEL_ENV === "production";

export const metadata: Metadata = {
  metadataBase: new URL("https://machinist.co"),
  title: {
    default: "Machinist",
    template: "%s | Machinist",
  },
  description:
    "Machinist builds work-capture systems for aviation maintenance teams.",
  // Link-preview cards (Slack, iMessage, LinkedIn, X) — image comes from
  // app/opengraph-image.png, which Next picks up automatically.
  openGraph: {
    siteName: "Machinist",
    type: "website",
    url: "https://machinist.co",
    title: "Machinist",
    description:
      "Machinist builds work-capture systems for aviation maintenance teams.",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Third-party marketing scripts (Google Tag Manager and Leadsy) must not run on
  // the same browser origin as authenticated /app or /bench sessions.
  const allowThirdPartyMarketingScripts =
    resolveBrandedProdAppOrigin(process.env) === null &&
    resolveBrandedProdBenchOrigin(process.env) === null;

  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/hero-bg.webp" as="image" type="image/webp" />
        {process.env.NODE_ENV === "development" && (
          <Script
            src="//unpkg.com/react-grab/dist/index.global.js"
            crossOrigin="anonymous"
            strategy="beforeInteractive"
          />
        )}
        {/* Analytics load during browser idle time (lazyOnload) so they
            never compete with page content for bandwidth or main-thread
            time. Disabled once /app or /bench is served from machinist.co so
            third-party marketing tags never share an origin with authenticated
            sessions. */}
        {allowThirdPartyMarketingScripts && (
          <>
            <Script
              src="https://www.googletagmanager.com/gtag/js?id=G-ENBE6GFB86"
              strategy="lazyOnload"
            />
            <Script id="gtag-init" strategy="lazyOnload">
              {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-ENBE6GFB86');`}
            </Script>
            {isVercelProduction && (
              <Script
                id="vtag-ai-js"
                src="https://r2.leadsy.ai/tag.js"
                data-pid="1xbHYxWAwZlrdU6bj"
                data-version="062024"
                strategy="lazyOnload"
              />
            )}
          </>
        )}
      </head>
      <body className={`${inter.variable} ${spaceGrotesk.variable} font-sans antialiased`}>
        <CurtainTransitionProvider>{children}</CurtainTransitionProvider>
        <Analytics />
        <AnalyticsHealthCheck />
      </body>
    </html>
  );
}
