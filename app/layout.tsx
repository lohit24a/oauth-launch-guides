import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";

// Space Grotesk (display) and Inter (body): vendored variable woff2, Latin subset, SIL OFL 1.1 (licences next to the files).
// next/font serves them from this origin, so the Content-Security-Policy is unchanged.
const display = localFont({ src: "./fonts/space-grotesk-latin-wght-normal.woff2", variable: "--font-display", weight: "300 700", display: "swap", fallback: ["system-ui", "sans-serif"] });
const body = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", variable: "--font-body", weight: "100 900", display: "swap", fallback: ["system-ui", "sans-serif"] });

export const metadata = { title: "OAuth Launch Guides", description: "What it takes to get your OAuth app live with a provider, with the evidence behind every line.", robots: { index: false, follow: false } };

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
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
