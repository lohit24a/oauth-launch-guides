import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "OAuth Launch Guides", description: "What it takes to get your OAuth app live with a provider, with the evidence behind every line.", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site"><a href="/">OAuth Launch Guides</a></header>
        <main>{children}</main>
      </body>
    </html>
  );
}
