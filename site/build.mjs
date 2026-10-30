#!/usr/bin/env node
// Export the public part of the listings and the agency services from Salesforce into
// site/public/data/*.json (the snapshot the website uses when the live API isn't reachable).
//
//   node site/build.mjs --org SSuiteRealEstate [--site https://<cloudfront>]
//
// With --site, each listing also gets its approved photos (read from <site>/photos/<ref>/index.json).
// Only public fields leave Salesforce: no owner, address, commission, mediation contract or IDs.
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { toPublicListing, toPublicService, withPublicPhotos, PUBLIC_LISTING_SOQL, PUBLIC_SERVICE_SOQL } from "../integrations/listing-api/src/public.mjs";

const args = process.argv.slice(2);
const i = args.indexOf("--org");
if (i === -1 || !args[i + 1]) {
  console.error("Usage: node site/build.mjs --org <alias>");
  process.exit(1);
}
const org = args[i + 1];
const s = args.indexOf("--site");
const site = s !== -1 ? args[s + 1]?.replace(/\/$/, "") : null;
const query = (soql) =>
  JSON.parse(execFileSync("sf", ["data", "query", "--query", soql, "--target-org", org, "--json"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] })).result.records;

const out = join(dirname(fileURLToPath(import.meta.url)), "public", "data");
mkdirSync(out, { recursive: true });

async function photoIndex(ref) {
  if (!site) return null;
  try {
    const r = await fetch(`${site}/photos/${encodeURIComponent(ref)}/index.json`, { signal: AbortSignal.timeout(10_000) });
    return r.ok && /json/.test(r.headers.get("content-type") || "") ? await r.json() : null;
  } catch {
    return null;
  }
}

const listings = await Promise.all(query(PUBLIC_LISTING_SOQL).map(toPublicListing).map(async (l) => withPublicPhotos(l, await photoIndex(l.reference), site)));
const services = query(PUBLIC_SERVICE_SOQL).map(toPublicService);
writeFileSync(join(out, "listings.json"), JSON.stringify(listings, null, 2));
writeFileSync(join(out, "services.json"), JSON.stringify(services, null, 2));
console.log(`site/public/data: ${listings.length} listings (${listings.filter((l) => l.photos).length} with photos), ${services.length} services`);
