import Image from "next/image";
import Link from "next/link";
import AnimatedGrid from "@/components/animated-grid";

export default function Home() {
  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-dark-950 to-dark-900">
      {/* Atmospheric Unsplash image — very low opacity for texture
          Photo: Jetliner on tarmac (https://unsplash.com/photos/rLoa6JfULPw) */}
      <div
        className="absolute inset-0 parallax-bg opacity-[0.12]"
        style={{ backgroundImage: "url('/hero-bg.webp')" }}
      />

      {/* Animated dot-grid background */}
      <AnimatedGrid />

      <h1 className="relative z-10 w-[min(84vw,48rem,110svh)]">
        <picture className="block">
          {/* The Arch film from slide 6 has extra width for the wordmark's entrance. */}
          <source
            media="(prefers-reduced-motion: no-preference)"
            type="image/webp"
            srcSet="/machinist-arch-slide-6.webp"
            width={1366}
            height={584}
          />
          <Image
            src="/machinist-arch-bold-ivory.svg"
            alt="Machinist"
            width={599}
            height={292}
            loading="eager"
            fetchPriority="high"
            className="h-auto w-full motion-safe:-mx-[7%] motion-safe:w-[114%] motion-safe:max-w-none"
          />
        </picture>
      </h1>

      {/* Footer — contact and legal links only */}
      <footer className="animate-fade-in-delay-3 absolute bottom-8 left-0 right-0 z-10 px-6">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-white/45">
          <div className="flex items-center gap-x-4">
            <span>&copy; 2026 Machinist</span>
            <a href="mailto:jake@machinist.co" className="transition-colors hover:text-white">
              jake@machinist.co
            </a>
          </div>
          <div className="flex items-center gap-x-4">
            <Link href="/legal/terms" className="transition-colors hover:text-white">
              Terms
            </Link>
            <Link href="/legal/privacy" className="transition-colors hover:text-white">
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
