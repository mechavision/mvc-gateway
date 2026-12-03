import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Sales Control Room",
  description:
    "Internal Machinist control room for choosing the right deck, one-pager, or field note before a sales or investor conversation.",
  robots: { index: false, follow: false },
};

// Point deck links at machinist.co, where staff sign in with Google. The staff
// session cookie lives on machinist.co, so a deck opened there is already
// signed in. Local dev goes straight to the deck dev server instead.
const pitchOrigin =
  process.env.NODE_ENV === "development"
    ? "http://localhost:3018"
    : "https://machinist.co";

const linkClassName =
  "text-[#0645ad] underline underline-offset-2 visited:text-[#0b0080]";

// HARD RULE: the gateway never stores or serves investor-deck PDFs. The live
// Seed Deck route is the source of truth, and recipient PDFs must be exported
// from that route immediately before they are sent.
function deckEntry(label: string, path: string) {
  return {
    label,
    href: `${pitchOrigin}${path}`,
  };
}

const deckLinks = [
  deckEntry("Complete deck (newest core deck, Machinist title)", "/pitch/complete"),
  deckEntry("Customer deck (complete deck, no robotics or fundraise)", "/pitch/complete/customer"),
  deckEntry("Core Deck (wedge-first)", "/pitch"),
  deckEntry("Core Deck (wedge-first, no logos)", "/pitch/no-logos"),
  deckEntry("Mission-first deck", "/pitch/mission"),
  deckEntry("Mission-first deck (no logos)", "/pitch/mission/no-logos"),
  // Uses the short share link (next.config.ts redirects /robots to
  // /pitch/robots). Local dev has no gateway redirect, so it goes straight to
  // the deck route there.
  {
    label: "Robotics deck (machinist.co/robots)",
    href:
      process.env.NODE_ENV === "development"
        ? `${pitchOrigin}/pitch/robots`
        : "https://machinist.co/robots",
  },
];

// `file: true` entries are static files (PDFs). They open in a new tab with a
// plain link, not a client-side route change. Files under /control-room/ sit
// behind the same staff Google sign-in as this page.
const onePagerLinks: { label: string; href: string; file?: boolean }[] = [
  {
    label: "Inspection one-pager, ivory (PDF)",
    href: "/control-room/one-pagers/machinist-one-pager-ivory.pdf",
    file: true,
  },
  {
    label: "Inspection one-pager, black with green band (PDF)",
    href: "/control-room/one-pagers/machinist-one-pager-green-band.pdf",
    file: true,
  },
  {
    label: "Machinist prospect one-pager",
    href: "/brief/aerovision",
  },
  {
    label: "Investor one-pager",
    href: "/brief/investor",
  },
  {
    label: "How Machinist works",
    href: "/brief/how-it-works",
  },
  {
    label: "V-Star brief",
    href: "/brief/vstar",
  },
  {
    label: "Field Notes",
    href: "/field-notes",
  },
];

const securityLinks = [
  {
    label: "Machinist Pilot IT and Security Packet",
    href: "https://app.notion.com/p/389e3aa3f83d81a08b16c20f8ee7334b",
  },
  {
    label: "Security section in Notion",
    href: "https://app.notion.com/p/389e3aa3f83d815e8250e88c7bfc9e57",
  },
];

const nextLinks = [
  "Robotics story one-pager, optional after deck is locked",
];

const storyReminders = [
  {
    id: "labor-shortage",
    body: (
      <>
        Start with scarce expert labor, not robots. Boeing projects 710,000 new
        commercial aviation maintenance technicians needed worldwide by 2044.{" "}
        <ExternalLink href="https://www.boeing.com/commercial/market/pilot-technician-outlook">
          Boeing PTO
        </ExternalLink>
      </>
    ),
  },
  {
    id: "aviation-wedge",
    body: (
      <>
        Aviation is the wedge. ATEC and Oliver Wyman say U.S. civil commercial
        aviation maintenance already has more than 431,000 personnel, but commercial
        air transport alone still faces a 2025 shortage in certificated mechanics.{" "}
        <ExternalLink href="https://www.atec-amt.org/pipeline-report">
          ATEC pipeline
        </ExternalLink>
      </>
    ),
  },
  {
    id: "mro-growth",
    body: (
      <>
        Demand is moving the wrong way. Oliver Wyman puts global aviation MRO at
        $119B in 2025 and $156B by 2035, driven by older aircraft and more flight
        hours.{" "}
        <ExternalLink href="https://www.oliverwyman.com/our-expertise/insights/2025/feb/global-fleet-and-mro-market-forecast-2025-2035.html">
          Oliver Wyman
        </ExternalLink>
      </>
    ),
  },
  {
    id: "industrial-pattern",
    body: (
      <>
        The broader industrial pattern is bigger. BLS counts 538,300 U.S.
        industrial machinery mechanics, maintenance workers, and millwrights, with
        13% growth and 54,200 openings per year projected through 2034.{" "}
        <ExternalLink href="https://www.bls.gov/ooh/installation-maintenance-and-repair/industrial-machinery-mechanics-and-maintenance-workers-and-millwrights.htm">
          BLS
        </ExternalLink>
      </>
    ),
  },
  {
    id: "documentation-wedge",
    body: (
      <>
        The wedge gets paid today. McKinsey says one-fifth of aviation maintenance
        technician jobs may go unfilled by 2033 and technicians can spend about 60%
        of the day researching, troubleshooting, and preparing reports.{" "}
        <ExternalLink href="https://www.mckinsey.com/industries/aerospace-and-defense/our-insights/the-generative-ai-opportunity-in-airline-maintenance">
          McKinsey
        </ExternalLink>
      </>
    ),
  },
  {
    id: "robotics-bottleneck",
    body: (
      <>
        Robots are arriving, but integration is the bottleneck. IFR counts 4.66M
        industrial robots in operation, while adoption is still constrained by
        vision, process design, and system integration expertise.{" "}
        <ExternalLink href="https://ifr.org/img/worldrobotics/Executive_Summary_WR_2025_Industrial_Robots.pdf">
          IFR
        </ExternalLink>
      </>
    ),
  },
  {
    id: "data-bridge",
    body: (
      <>
        Data is the bridge from documentation to robots. EgoMimic shows egocentric
        human video can scale imitation learning, and NVIDIA GR00T trains on
        real-robot trajectories, human videos, and synthetic data.{" "}
        <ExternalLink href="https://arxiv.org/abs/2410.24221">EgoMimic</ExternalLink>
        {", "}
        <ExternalLink href="https://arxiv.org/abs/2503.14734">GR00T</ExternalLink>
      </>
    ),
  },
  {
    id: "mvc-story",
    body: (
      <>
        Machinist story: glasses observe, mechanic just does the job, human reviews and
        signs. We solve the urgent documentation problem while collecting the
        expert maintenance data robots will need.
      </>
    ),
  },
];

export default function ControlRoomPage() {
  return (
    <main className="min-h-screen bg-white px-6 py-10 font-serif text-[17px] leading-[1.55] text-black">
      <div className="mx-auto max-w-[680px]">
        <h1 className="text-[28px] font-normal leading-tight">Jake sales control room</h1>
        <p className="mt-4">
          Quick links for Machinist decks, one-pagers, and follow-up material.
        </p>

        <Section title="Decks">
          <p
            className="mb-3 border-l-4 border-[#b3261e] pl-3"
            data-deck-source-of-truth="live-route-only"
          >
            These live routes are the only source of truth. Never reuse a cached
            deck PDF. Export a fresh recipient PDF from the chosen route immediately
            before sending it.
          </p>
          <ul className="list-disc pl-6">
            {deckLinks.map((deck) => (
              <li key={deck.href}>
                <a
                  href={deck.href}
                  target="_blank"
                  rel="noreferrer"
                  className={linkClassName}
                >
                  {deck.label}
                </a>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="One-pagers">
          <ul className="list-disc pl-6">
            {onePagerLinks.map((link) => (
              <li key={link.href}>
                {link.file ? (
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className={linkClassName}
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link
                    href={link.href}
                    prefetch={false}
                    className={linkClassName}
                  >
                    {link.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Operations">
          <ul className="list-disc pl-6">
            <li>
              <ExternalLink href="https://mechanicalvisioncorp.com/aerovision/console">
                Machinist Employee Console
              </ExternalLink>
            </li>
          </ul>
        </Section>

        <Section title="Architecture">
          <ul className="list-disc pl-6">
            <li>
              <a
                href="/control-room-architecture.html"
                className={linkClassName}
              >
                Machinist system architecture (end-to-end)
              </a>
            </li>
          </ul>
        </Section>

        <Section title="Security">
          <ul className="list-disc pl-6">
            {securityLinks.map((link) => (
              <li key={link.href}>
                <ExternalLink href={link.href}>{link.label}</ExternalLink>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Next">
          <ul className="list-disc pl-6">
            {nextLinks.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Section>

        <Section title="Story reminders">
          <ul className="list-disc pl-6">
            {storyReminders.map((item) => (
              <li key={item.id}>{item.body}</li>
            ))}
          </ul>
        </Section>
      </div>
    </main>
  );
}

function ExternalLink({
  href,
  children,
}: Readonly<{
  href: string;
  children: ReactNode;
}>) {
  return (
    <a href={href} className={linkClassName} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

function Section({
  title,
  children,
}: Readonly<{
  title: string;
  children: ReactNode;
}>) {
  // Keep the page intentionally plain: just headings and links.
  return (
    <section className="mt-8">
      <h2 className="text-[20px] font-normal">{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}
