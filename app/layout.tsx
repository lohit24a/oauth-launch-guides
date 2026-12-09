import type { ReactNode } from "react";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { DEFAULT_TITLE, SITE_DESCRIPTION, SITE_NAME, siteOrigin } from "../src/lib/app/site.ts";
import "./globals.css";

// Space Grotesk (display) and Inter (body): vendored variable woff2, Latin subset, SIL OFL 1.1 (licences next to the files).
// next/font serves them from this origin, so the Content-Security-Policy is unchanged.
const display = localFont({ src: "./fonts/space-grotesk-latin-wght-normal.woff2", variable: "--font-display", weight: "300 700", display: "swap", fallback: ["system-ui", "sans-serif"] });
const body = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", variable: "--font-body", weight: "100 900", display: "swap", fallback: ["system-ui", "sans-serif"] });

// Fail-closed default: every page is noindex unless it opts in through pageMetadata (the homepage and the reviewed guides, and only
// on the production deployment; src/lib/app/site.ts). The origin comes from Vercel's production host and is unknown in local builds.
const origin = siteOrigin(process.env);
export const metadata: Metadata = {
  ...(origin ? { metadataBase: new URL(origin) } : {}),
  title: { default: DEFAULT_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <header className="site">
          <div className="site-inner">
            <a href="/" className="brand">
              <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true"><rect x="1" y="1" width="24" height="24" rx="7" fill="#EFF6FF" stroke="#93C5FD" /><circle cx="7.5" cy="17.5" r="2.2" fill="#2563EB" /><circle cx="18.5" cy="8.5" r="2.2" stroke="#0F766E" strokeWidth="1.6" /><path d="M9.7 17.5h3.8a3 3 0 0 0 3-3v-3.8" stroke="#2563EB" strokeWidth="1.6" strokeLinecap="round" /></svg>
              OAuth Launch Guides
            </a>
            <nav className="site-nav" aria-label="Main">
              <a href="/">Home</a>
              <a href="/#guides">Reviewed guides</a>
              <a href="/#how-it-works">How it works</a>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-foot">
          <div className="site-foot-inner">
            <p><strong>OAuth Launch Guides</strong> helps developers see what an OAuth integration needs before they build it. Reviewed guides are checked by a person against listed sources; AI-generated guides are labelled and are not reviewed.</p>
            <p><a href="/#guides">Reviewed guides</a> · <a href="/#how-it-works">How it works</a></p>
          </div>
        </footer>
      </body>
    </html>
  );
}
