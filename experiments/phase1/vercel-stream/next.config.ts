import type { NextConfig } from "next";

// Pin the Turbopack workspace root to this folder (the parent package has its own lockfile).
const config: NextConfig = { turbopack: { root: __dirname } };

export default config;
