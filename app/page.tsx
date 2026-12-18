import Image from "next/image";
import Link from "next/link";
import { Lexend, Source_Serif_4 } from "next/font/google";

// Brand typeface (logo, footer) and the dictionary-entry serif.
const lexend = Lexend({
  subsets: ["latin"],
  variable: "--font-lexend",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-source-serif",
});

// Machinist brand colors (one-pager and slide template).
const IVORY = "#EDEAE0";
const GUNMETAL_GREEN = "#37473D";
const MACHINIST_GREEN = "#8DBD91";
const INK = "#3E4043";
const MUTED = "#63655F";

const senses = [
  {
    number: "1",
    text: "A craftsperson who precisely shapes raw metal into components.",
    color: INK,
  },
  {
    number: "2",
    text: "Software that precisely shapes raw physical work into insight and action.",
    color: GUNMETAL_GREEN,
  },
];

// Homepage: the wordmark set as a dictionary headword, with the definition
// underneath. The trade is sense 1, Machinist is sense 2.
export default function Home() {
  return (
    <main
      className={`${lexend.variable} ${sourceSerif.variable} flex min-h-svh flex-col px-[clamp(24px,5.5vw,80px)] pb-9 pt-12`}
      style={{ backgroundColor: IVORY, color: INK }}
    >
      <div className="flex flex-1 items-center justify-center pb-14 pt-10">
        <article
          className="w-full max-w-[640px]"
          style={{ fontFamily: "var(--font-source-serif), Georgia, serif" }}
        >
          <h1 className="m-0">
            <Image
              src="/machinist-lockup-gunmetal.svg"
              alt="Machinist"
              width={170}
              height={30}
              loading="eager"
              fetchPriority="high"
              className="block h-auto w-full max-w-[440px]"
            />
          </h1>

          <p className="mt-5 text-[21px] leading-[1.4]">
            muh-SHEE-nist{" "}
            <span aria-hidden="true" className="px-1" style={{ color: MACHINIST_GREEN }}>
              ·
            </span>{" "}
            <em style={{ color: GUNMETAL_GREEN }}>noun</em>
          </p>

          <div
            className="mb-[18px] mt-[22px] h-px"
            style={{ backgroundColor: "rgba(55, 71, 61, 0.28)" }}
          />

          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {senses.map((sense) => (
              <li
                key={sense.number}
                className="grid grid-cols-[38px_minmax(0,1fr)] text-[20px] leading-[1.5]"
              >
                <span className="font-bold" style={{ color: GUNMETAL_GREEN }}>
                  {sense.number} :
                </span>
                <span className="text-pretty" style={{ color: sense.color }}>
                  {sense.text}
                </span>
              </li>
            ))}
          </ol>
        </article>
      </div>

      {/* Footer — contact and legal links only */}
      <footer
        className="flex flex-wrap gap-x-6 gap-y-1.5 border-t pt-4 text-[13px] font-light"
        style={{
          borderColor: "rgba(55, 71, 61, 0.25)",
          color: MUTED,
          fontFamily: "var(--font-lexend), sans-serif",
        }}
      >
        <span>&copy; 2026 Machinist</span>
        <a href="mailto:hello@machinist.co" className="transition-colors hover:text-[#26292E]">
          hello@machinist.co
        </a>
        <Link href="/legal/terms" className="transition-colors hover:text-[#26292E]">
          Terms
        </Link>
        <Link href="/legal/privacy" className="transition-colors hover:text-[#26292E]">
          Privacy
        </Link>
      </footer>
    </main>
  );
}
