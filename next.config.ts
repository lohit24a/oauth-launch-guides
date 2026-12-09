import type { NextConfig } from "next";

const dev = process.env["NODE_ENV"] === "development";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, // Next's inline bootstrap; eval only for dev reload
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  // files read at run time by server code
  outputFileTracingIncludes: { "/**": ["./content/**/*", "./experiments/phase1/human-observations/*.json"] },
  async headers() {
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" }, // share ids must not leak to source sites
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // Shares (AI-generated, reviewed v1, correction notices) and the API are never indexed. Pages that may be indexed (the homepage and
      // the reviewed guides) opt in through their own metadata, and only on the production deployment (src/lib/app/site.ts).
      { source: "/g/:path*", headers: noindex },
      { source: "/api/:path*", headers: noindex },
    ];
  },
};

export default config;
