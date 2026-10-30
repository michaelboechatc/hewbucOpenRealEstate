#!/usr/bin/env node
// Property photos from the terminal (agent side). Calls the listing API with the x-api-key from SSM;
// the key is read at run time and never printed.
//
//   node scripts/photos/photos.mjs link    CD-2026-019 [days]          upload link for the owner (default 7 days)
//   node scripts/photos/photos.mjs list    CD-2026-019                 uploads waiting for review (+ preview links) and published photos
//   node scripts/photos/photos.mjs approve CD-2026-019 --all [--cover <key>]   publish every waiting upload, oldest first
//   node scripts/photos/photos.mjs approve CD-2026-019 <key> <key> … [--cover <key>]  publish these, in this order
//   node scripts/photos/photos.mjs remove  CD-2026-019 02.jpg …        unpublish published photos
//   node scripts/photos/photos.mjs discard CD-2026-019 <key> …         delete uploads you won't publish
//
// <key> is the file name shown by "list" (e.g. 3f2c….jpg). Options: AWS_PROFILE (default "default"),
// REGION (eu-central-1), API_STACK (casa-douro-listing-api), SSM_PREFIX (/casa-douro/listing-api).
import { execFileSync } from "node:child_process";

const PROFILE = process.env.AWS_PROFILE || "default";
const REGION = process.env.REGION || "eu-central-1";
const API_STACK = process.env.API_STACK || "casa-douro-listing-api";
const SSM = process.env.SSM_PREFIX || "/casa-douro/listing-api";

const [cmd, ref, ...rest] = process.argv.slice(2);
const usage = () => {
  console.error("Usage: photos.mjs link|list|approve|remove|discard <ref> [...]  (see the header of this file)");
  process.exit(2);
};
if (!cmd || !ref) usage();

const aws = (args) => execFileSync("aws", ["--profile", PROFILE, "--region", REGION, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const API = aws(["cloudformation", "describe-stacks", "--stack-name", API_STACK, "--query", "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue", "--output", "text"]).replace(/\/$/, "");
const KEY = aws(["ssm", "get-parameter", "--with-decryption", "--name", `${SSM}/api-key`, "--query", "Parameter.Value", "--output", "text"]);

async function call(method, path, body) {
  const r = await fetch(API + path, { method, headers: { "x-api-key": KEY, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`${method} ${path} → ${r.status}: ${JSON.stringify(json)}`);
    process.exit(1);
  }
  return json;
}

const opt = (name) => { const i = rest.indexOf(name); return i === -1 ? null : rest.splice(i, 2)[1]; };
const mb = (n) => (n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

if (cmd === "link") {
  const r = await call("POST", "/photos/link", { ref, days: rest[0] ? Number(rest[0]) : 7 });
  console.log(`${r.title} (${r.ref})\nLink for the owner, valid until ${r.expiresAt}:\n\n${r.url}\n`);
} else if (cmd === "list") {
  const r = await call("GET", `/photos/incoming?ref=${encodeURIComponent(ref)}`);
  console.log(`${r.title} (${r.ref})`);
  console.log(`\nWaiting for review: ${r.incoming.length}`);
  for (const p of r.incoming) console.log(`  ${p.name}  ${mb(p.size)}  ${p.uploadedAt}\n    preview (1 h): ${p.previewUrl}`);
  const pub = r.published;
  console.log(`\nPublished: ${pub ? pub.photos.length : 0}${pub ? ` (cover ${pub.cover}, updated ${pub.updatedAt})` : ""}`);
  for (const u of pub?.urls || []) console.log(`  ${u}`);
} else if (cmd === "approve") {
  const cover = opt("--cover");
  let keys = rest.filter((k) => k !== "--all");
  if (rest.includes("--all")) keys = (await call("GET", `/photos/incoming?ref=${encodeURIComponent(ref)}`)).incoming.map((p) => p.name);
  if (!keys.length && !cover) usage();
  const r = await call("POST", "/photos/approve", { ref, keys, ...(cover ? { cover } : {}) });
  console.log(`Approved ${r.approved.length}${r.skipped.length ? `, skipped ${r.skipped.length}: ${r.skipped.map((s) => `${s.key} (${s.error})`).join("; ")}` : ""}`);
  console.log(`Published now: ${r.index?.photos.length || 0}, cover ${r.index?.cover || "-"} · CDN cache: ${r.cdn || "n/a"}`);
  console.log(`Salesforce: ${r.salesforce.requeued} portal ads re-queued, onboarding ${r.salesforce.onboarding}`);
  for (const u of r.urls || []) console.log(`  ${u}`);
} else if (cmd === "remove" || cmd === "discard") {
  if (!rest.length) usage();
  const r = await call("POST", "/photos/remove", { ref, ...(cmd === "remove" ? { names: rest } : { incoming: rest }) });
  console.log(cmd === "remove" ? `Unpublished ${r.removed.join(", ")}. Published now: ${r.index?.photos.length || 0}` : `Discarded ${r.discarded.length} uploads`);
  if (r.salesforce) console.log(`Salesforce: ${r.salesforce.requeued} portal ads re-queued, onboarding ${r.salesforce.onboarding}`);
} else usage();
