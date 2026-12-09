// robots.txt: only the API is blocked in production; shares stay crawlable so their noindex header is seen. Everything is
// disallowed outside production. The rules live in src/lib/app/site.ts (tested).
import type { MetadataRoute } from "next";
import { robotsRules } from "../src/lib/app/site.ts";

export default function robots(): MetadataRoute.Robots {
  return robotsRules(process.env);
}
