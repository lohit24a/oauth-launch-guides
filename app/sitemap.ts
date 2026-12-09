// sitemap.xml: the homepage and the reviewed guides at their bare paths; empty outside production (src/lib/app/site.ts, tested).
import type { MetadataRoute } from "next";
import { productionCurated } from "../src/lib/curated/registry.ts";
import { reviewedEntries, sitemapEntries } from "../src/lib/app/site.ts";

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries(process.env, reviewedEntries(productionCurated().list()));
}
