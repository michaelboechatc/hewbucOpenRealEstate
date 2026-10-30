#!/usr/bin/env node
// Regression test for the whole kit: Salesforce org, listing API, website, payments.
// Most checks are read-only: write attempts are ones that MUST be refused (validation rules),
// and POSTs are invalid or honeypot requests that create nothing. The "End-to-end" group creates
// temporary "[regression] …" records (account, property, ad, deal, lead, event) and deletes them.
//
//   SF_ORG=starter-demo node scripts/test/regression.mjs              # everything
//   SF_ORG=starter-demo node scripts/test/regression.mjs --read-only  # skip the end-to-end group
//
// The photo end-to-end checks upload a generated 32×24 test image (no people, no places) and remove it again.
//
// Optional: AWS_PROFILE (default "default"), REGION (default eu-central-1),
//           API_STACK (casa-douro-listing-api), SITE_STACK (casa-douro-site), SSM_PREFIX (/casa-douro/listing-api)
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";

const ORG = process.env.SF_ORG || process.argv[process.argv.indexOf("--org") + 1];
if (!ORG || ORG.startsWith("-")) {
  console.error("Set SF_ORG=<org alias> (or --org <alias>)");
  process.exit(2);
}
const PROFILE = process.env.AWS_PROFILE || "default";
const REGION = process.env.REGION || "eu-central-1";
const API_STACK = process.env.API_STACK || "casa-douro-listing-api";
const SITE_STACK = process.env.SITE_STACK || "casa-douro-site";
const SSM = process.env.SSM_PREFIX || "/casa-douro/listing-api";
const READ_ONLY = process.argv.includes("--read-only");

// ---------- helpers ----------
const results = [];
let section = "";
const group = (name) => { section = name; console.log(`\n${name}`); };
async function test(name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push({ section, name, ok: true });
    console.log(`  PASS  ${name}${note ? `  (${note})` : ""}  ${Date.now() - t0}ms`);
  } catch (e) {
    results.push({ section, name, ok: false, error: e.message });
    console.log(`  FAIL  ${name}\n        ${e.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 20e6 });
}
function sfJson(args, { allowFail = false } = {}) {
  let out;
  try {
    out = run("sf", [...args, "-o", ORG, "--json"]);
  } catch (e) {
    out = e.stdout?.toString() || "";
    if (!allowFail) throw new Error((JSON.parse(out || "{}").message || e.message).slice(0, 300));
  }
  return JSON.parse(out);
}
const soql = (q, tooling = false) => sfJson(["data", "query", "-q", q, ...(tooling ? ["--use-tooling-api"] : [])]).result.records;
const aws = (args) => run("aws", ["--profile", PROFILE, "--region", REGION, ...args]).trim();
const secret = (name) => aws(["ssm", "get-parameter", "--with-decryption", "--name", `${SSM}/${name}`, "--query", "Parameter.Value", "--output", "text"]);
const stackOutput = (stack, key) => aws(["cloudformation", "describe-stacks", "--stack-name", stack, "--query", `Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue`, "--output", "text"]);

async function http(url, opts = {}) {
  const t0 = Date.now();
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30_000), ...opts });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, json, ms: Date.now() - t0 };
}

// ---------- photo helpers ----------
// Generated 32×24 gradient JPEG with an EXIF block, plus an extra APP1 "EXIF" segment holding a fake GPS
// marker, so the test can check that published photos carry no metadata.
const TEST_JPEG = (() => {
  const base = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAIKADAAQAAAABAAAAGAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAGAAgAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAv/aAAwDAQACEQMRAD8A+W7TROny101ponT5a7i00Tp8tdNaaJ0+Wv1DFZx5niZFn+2pxFponT5a6a00Tp8tdxaaJ0+WumtNE6fLXymKzjzP6AyLP9tT/9DYtNE6fLXTWmidPlp9p2rprTtXNisVU7n855FjKumoy00Tp8tdPaaJ0+Wn2naumtO1fJ4rFVO5/QGRYyrpqf/Z", "base64");
  const payload = Buffer.from("Exif\0\0GPS-TEST-41.1496N-8.6109W");
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  return Buffer.concat([base.subarray(0, 2), app1, base.subarray(2)]);
})();
// Upload token like the Lambda's (to test expired / forged links)
const photoToken = (ref, exp) => `${exp}.${createHmac("sha256", PHOTO_SECRET).update(`photos|${ref}|${exp}`).digest("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}`;
const apiJson = (path, body, headers = {}) => http(`${API}${path}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
const admin = (path, body) => apiJson(path, body, { "x-api-key": KEY });
const tokenOf = (url) => new URL(url).searchParams.get("t");
async function uploadTestPhotos(ref, t, n) {
  const r = await apiJson("/photos/upload-url", { ref, t, files: Array.from({ length: n }, (_, i) => ({ name: `regression-${i + 1}.jpg`, type: "image/jpeg", size: TEST_JPEG.length })) });
  assert(r.status === 200 && r.json.uploads?.length === n, `upload-url ${r.status}: ${r.text.slice(0, 160)}`);
  for (const u of r.json.uploads) {
    const put = await http(u.url, { method: "PUT", headers: u.headers, body: TEST_JPEG });
    assert(put.status === 200, `S3 PUT ${put.status}: ${put.text.slice(0, 160)}`);
  }
  return r.json.uploads.map((u) => u.key);
}

// ---------- setup ----------
const API = stackOutput(API_STACK, "ApiUrl").replace(/\/$/, "");
const SITE = stackOutput(SITE_STACK, "SiteUrl").replace(/\/$/, "");
const BUCKET = stackOutput(SITE_STACK, "BucketName");
const KEY = secret("api-key");
const FEED = secret("feed-token");
const OLX_SECRET = secret("olx-webhook-secret");
const PHOTO_SECRET = secret("photo-upload-secret");
const PHOTOS_BUCKET = stackOutput(API_STACK, "PhotosBucket");
console.log(`Org ${ORG} · API ${API} · Site ${SITE}`);

// ---------- Salesforce ----------
group("Salesforce org");

await test("Org is reachable", () => {
  const r = sfJson(["org", "display"]).result;
  assert(r.connectedStatus === "Connected" || r.id, "org not connected");
  return r.instanceUrl;
});

await test("Custom fields deployed (Asset 25, Product2 2, Opportunity 14, Lead 7)", () => {
  const want = { Asset: 25, Product2: 2, Opportunity: 14, Lead: 7 };
  const got = {};
  for (const o of Object.keys(want)) got[o] = sfJson(["sobject", "describe", "-s", o]).result.fields.filter((f) => f.custom).length;
  for (const [o, n] of Object.entries(want)) assert(got[o] >= n, `${o}: ${got[o]} custom fields, expected ${n}`);
  return JSON.stringify(got);
});

await test("Flows active", () => {
  const names = ["Deal_Verification_Checklist", "Property_Onboarding_Checklist", "Deal_Stage_Updates_Property_Status", "Property_Change_Marks_Publications_Pending"];
  const rows = soql(`SELECT ApiName, IsActive FROM FlowDefinitionView WHERE ApiName IN ('${names.join("','")}')`);
  for (const n of names) assert(rows.find((r) => r.ApiName === n)?.IsActive, `${n} missing or inactive (run scripts/setup/activate-flows.mjs)`);
});

await test("Validation rules active", () => {
  const names = ["Checklist_Required_To_Sign", "Deal_Type_Required_After_Viewing", "Cannot_Publish_Incomplete"];
  const rows = soql(`SELECT ValidationName, Active FROM ValidationRule WHERE ValidationName IN ('${names.join("','")}')`, true);
  for (const n of names) assert(rows.find((r) => r.ValidationName === n)?.Active, `${n} missing or inactive`);
});

await test("Demo data loaded", () => {
  const c = (q) => soql(q)[0]?.expr0 ?? 0;
  const counts = {
    propertyTypes: c("SELECT COUNT(Id) FROM Product2 WHERE Family = 'Property'"),
    services: c("SELECT COUNT(Id) FROM Product2 WHERE Family = 'Agency Service'"),
    properties: c("SELECT COUNT(Id) FROM Asset WHERE ParentId = null AND Product2.Family = 'Property'"),
    deals: c("SELECT COUNT(Id) FROM Opportunity"),
    leads: c("SELECT COUNT(Id) FROM Lead"),
    publications: c("SELECT COUNT(Id) FROM Asset WHERE ParentId != null AND Portal__c != null"),
  };
  const min = { propertyTypes: 12, services: 6, properties: 9, deals: 8, leads: 20, publications: 7 };
  for (const [k, n] of Object.entries(min)) assert(counts[k] >= n, `${k}: ${counts[k]} < ${n}`);
  return JSON.stringify(counts);
});

await test("Commission + 23% VAT calculated", () => {
  const rows = soql("SELECT Name, Commission_Amount__c, Commission_VAT__c, Commission_Total__c FROM Opportunity WHERE Commission_Amount__c > 0");
  assert(rows.length > 0, "no deal has a commission");
  for (const r of rows) {
    const vat = Math.round(r.Commission_Amount__c * 0.23 * 100) / 100;
    assert(Math.abs(r.Commission_VAT__c - vat) < 0.02, `${r.Name}: VAT ${r.Commission_VAT__c}, expected ${vat}`);
    assert(Math.abs(r.Commission_Total__c - (r.Commission_Amount__c + vat)) < 0.02, `${r.Name}: total wrong`);
  }
  return `${rows.length} deals`;
});

await test("Missing for Portals: drafts list gaps, published ones are complete", () => {
  const rows = soql("SELECT Reference__c, Status, Missing_for_Portals__c FROM Asset WHERE ParentId = null AND Product2.Family = 'Property'");
  const published = rows.filter((r) => r.Status === "Published");
  assert(published.length > 0, "no published property");
  for (const r of published) assert(!r.Missing_for_Portals__c, `${r.Reference__c} is Published but missing: ${r.Missing_for_Portals__c}`);
  const gaps = rows.filter((r) => r.Missing_for_Portals__c);
  assert(gaps.length > 0, "expected at least one draft with gaps");
  return `${published.length} published, ${gaps.length} with gaps`;
});

await test("Onboarding: live properties done, drafts show open items", () => {
  const rows = soql("SELECT Reference__c, Status, Missing_for_Portals__c FROM Asset WHERE ParentId = null AND Product2.Family = 'Property'");
  const live = rows.filter((r) => ["Ready to Publish", "Published", "Reserved"].includes(r.Status));
  const notDone = live.filter((r) => /Onboarding checklist/.test(r.Missing_for_Portals__c || "")).map((r) => r.Reference__c);
  assert(!notDone.length, `live but onboarding not done: ${notDone.join(", ")}`);
  const open = rows.filter((r) => /Onboarding checklist/.test(r.Missing_for_Portals__c || ""));
  assert(open.length > 0, "expected a draft with open onboarding items");
  return open.map((r) => `${r.Reference__c}: ${r.Missing_for_Portals__c.match(/Onboarding checklist: \d+ open/)[0]}`).join(", ");
});

await test("Rule: incomplete property can't be published", () => {
  const p = soql("SELECT Id, Reference__c, Status FROM Asset WHERE ParentId = null AND Product2.Family = 'Property' AND Missing_for_Portals__c != null LIMIT 1")[0];
  assert(p, "no incomplete property to test with");
  const r = sfJson(["data", "update", "record", "-s", "Asset", "-i", p.Id, "-v", "Status=Published"], { allowFail: true });
  if (r.status === 0) {
    sfJson(["data", "update", "record", "-s", "Asset", "-i", p.Id, "-v", `Status='${p.Status}'`]); // put it back
    throw new Error(`update was accepted for ${p.Reference__c} (reverted)`);
  }
  const after = soql(`SELECT Status FROM Asset WHERE Id = '${p.Id}'`)[0];
  assert(after.Status === p.Status, "status changed");
  return `${p.Reference__c} refused`;
});

await test("Rule: deal can't be signed with checklist incomplete", () => {
  const o = soql("SELECT Id, Name, StageName FROM Opportunity WHERE Checklist_Complete__c = false AND IsClosed = false AND StageName != 'Contract Signed' LIMIT 1")[0];
  assert(o, "no open deal with incomplete checklist");
  const r = sfJson(["data", "update", "record", "-s", "Opportunity", "-i", o.Id, "-v", "StageName='Contract Signed'"], { allowFail: true });
  if (r.status === 0) {
    sfJson(["data", "update", "record", "-s", "Opportunity", "-i", o.Id, "-v", `StageName='${o.StageName}'`]); // put it back
    throw new Error(`update was accepted for ${o.Name} (reverted)`);
  }
  const after = soql(`SELECT StageName FROM Opportunity WHERE Id = '${o.Id}'`)[0];
  assert(after.StageName === o.StageName, "stage changed");
  return `"${o.Name}" refused`;
});

await test("Services have a payment link", () => {
  const rows = soql("SELECT ProductCode, DisplayUrl FROM Product2 WHERE Family = 'Agency Service' AND IsActive = true");
  const missing = rows.filter((r) => !/^https:\/\//.test(r.DisplayUrl || "")).map((r) => r.ProductCode);
  assert(!missing.length, `no payment link: ${missing.join(", ")}`);
  return `${rows.length} services`;
});

// ---------- API ----------
group("Listing API");
const PRIVATE = ["Owner", "owner", "ownerId", "AccountId", "address", "Address__c", "commission", "salesforceId", "Id"];

await test("GET /health", async () => {
  const r = await http(`${API}/health`);
  assert(r.status === 200 && r.json?.ok, `status ${r.status}`);
  return `${r.ms}ms`;
});

await test("Salesforce login works (live /public/listings)", async () => {
  const r = await http(`${API}/public/listings`);
  assert(r.status === 200 && Array.isArray(r.json), `status ${r.status}: ${r.text.slice(0, 120)}`);
  assert(r.json.length > 0, "no public listings");
  return `${r.json.length} listings`;
});

await test("/public/listings exposes public fields only", async () => {
  const r = await http(`${API}/public/listings`);
  const leaked = r.json.flatMap((l) => PRIVATE.filter((k) => k in l));
  assert(!leaked.length, `private fields exposed: ${[...new Set(leaked)].join(", ")}`);
  for (const l of r.json) assert(l.energyRating, `${l.reference}: no energy rating (required in PT ads)`);
});

await test("/public/services returns services with payment links", async () => {
  const r = await http(`${API}/public/services`);
  assert(r.status === 200 && Array.isArray(r.json), `status ${r.status}`);
  const paid = r.json.filter((s) => s.payUrl).length;
  assert(paid === r.json.length, `${paid} of ${r.json.length} have payUrl`);
  return `${paid} services`;
});

await test("Admin endpoints refuse requests without x-api-key", async () => {
  for (const p of ["/listings", "/sync/plan"]) {
    const r = await http(`${API}${p}`);
    assert(r.status === 401, `${p}: ${r.status}`);
  }
  const bad = await http(`${API}/listings`, { headers: { "x-api-key": "wrong" } });
  assert(bad.status === 401, `wrong key: ${bad.status}`);
});

await test("GET /listings and /sync/plan with x-api-key", async () => {
  const l = await http(`${API}/listings`, { headers: { "x-api-key": KEY } });
  assert(l.status === 200 && Array.isArray(l.json), `/listings ${l.status}`);
  const p = await http(`${API}/sync/plan`, { headers: { "x-api-key": KEY } });
  assert(p.status === 200 && Array.isArray(p.json), `/sync/plan ${p.status}`);
  const actions = p.json.reduce((m, j) => ({ ...m, [j.action]: (m[j.action] || 0) + 1 }), {});
  return `${l.json.length} listings, plan ${JSON.stringify(actions)}`;
});

await test("XML feeds: token required, valid XML", async () => {
  const bad = await http(`${API}/feed/idealista.xml?token=wrong`);
  assert(bad.status === 401, `wrong token: ${bad.status}`);
  for (const portal of ["idealista", "casa-sapo", "supercasa", "website"]) {
    const r = await http(`${API}/feed/${portal}.xml?token=${FEED}`);
    assert(r.status === 200 && r.text.startsWith("<?xml"), `${portal}: ${r.status}`);
  }
});

await test("Meet me page and validation (nothing created)", async () => {
  const ref = (await http(`${API}/public/listings`)).json[0]?.reference;
  const page = await http(`${API}/meet?listing=${encodeURIComponent(ref || "")}`);
  assert(page.status === 200 && /<form/i.test(page.text), `page ${page.status}`);
  const js = await http(`${API}/meet/button.js`);
  assert(js.status === 200 && js.text.includes("data-listing"), `button.js ${js.status}`);
  const post = (b) => http(`${API}/meet`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  assert((await post({ firstName: "X" })).status === 400, "missing name/contact accepted");
  assert((await post({ lastName: "X", email: "not-an-email" })).status === 400, "bad email accepted");
  assert((await post({ lastName: "X", email: "x@example.com", when: "2000-01-01T10:00" })).status === 400, "past time accepted");
  const bot = await post({ website: "spam", lastName: "Bot", email: "bot@example.com" });
  assert(bot.status === 200 && bot.json?.ok && !bot.json.leadId, "honeypot not silently ignored");
});

await test("OLX webhook: ping OK, forged refused, signed accepted < 2 s", async () => {
  const post = (body, sig) => http(`${API}/webhooks/olx`, { method: "POST", headers: { "content-type": "application/json", ...(sig ? { "x-signature": sig } : {}) }, body: JSON.stringify(body) });
  const ping = await post({});
  assert(ping.status === 200, `ping ${ping.status}`);
  const ev = { transaction_id: `regression-${Date.now()}`, object_id: "00000000-regression", flow: "advert_lifecycle", event_type: "advert_state_changed", data: { code: "active" } };
  assert((await post(ev, "deadbeef")).status === 401, "forged signature accepted");
  const sig = createHmac("sha1", OLX_SECRET).update(`${ev.object_id},${ev.transaction_id}`).digest("hex");
  const ok = await post(ev, sig);
  assert(ok.status === 200, `signed ${ok.status}`);
  assert(ok.ms < 2000, `took ${ok.ms}ms (OLX limit 2000ms)`);
  return `${ok.ms}ms`;
});

await test("OLX OAuth pages", async () => {
  const bare = await http(`${API}/oauth/imovirtual/callback`);
  assert(bare.status === 200, `bare callback ${bare.status}`);
  const bad = await http(`${API}/oauth/imovirtual/callback?code=x&state=forged`);
  assert(bad.status === 400, `forged state ${bad.status}`);
  const noTok = await http(`${API}/oauth/imovirtual/start`);
  assert(noTok.status === 401, `start without token ${noTok.status}`);
  const start = await http(`${API}/oauth/imovirtual/start?token=${FEED}`);
  assert([302, 400].includes(start.status), `start ${start.status}`);
  return start.status === 302 ? "credentials set, redirects to OLX" : "waiting for OLX credentials";
});

await test("CORS allows the website origin", async () => {
  const r = await http(`${API}/public/listings`, { method: "OPTIONS", headers: { Origin: SITE, "Access-Control-Request-Method": "GET" } });
  const allow = r.headers.get("access-control-allow-origin");
  assert(allow === "*" || allow === SITE, `allow-origin: ${allow}`);
});

await test("Photo upload link: required, forged, expired and other-property tokens refused", async () => {
  const ref = (await http(`${API}/public/listings`)).json[0].reference;
  const now = Math.floor(Date.now() / 1000);
  const session = (r, t) => apiJson(`/photos/session?ref=${encodeURIComponent(r)}${t ? `&t=${encodeURIComponent(t)}` : ""}`);
  assert((await session(ref)).status === 401, "no token accepted");
  assert((await session(ref, "123.abc")).status === 401, "garbage token accepted");
  const forged = photoToken(ref, now + 3600).replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  assert((await session(ref, forged)).status === 401, "forged token accepted");
  const expired = await session(ref, photoToken(ref, now - 60));
  assert(expired.status === 401 && expired.json?.reason === "expired", `expired token: ${expired.status} ${expired.text.slice(0, 80)}`);
  assert((await session("CD-0000-000", photoToken(ref, now + 3600))).status === 401, "token for another property accepted");
  const valid = await session(ref, photoToken(ref, now + 3600));
  assert(valid.status === 200 && valid.json.ref === ref, `valid token: ${valid.status}`);
  const noKey = await apiJson("/photos/link", { ref });
  assert(noKey.status === 401, `/photos/link without x-api-key: ${noKey.status}`);
  return `${ref}: 5 bad tokens refused, valid one accepted`;
});

await test("Photo upload URLs only for JPEG/PNG/HEIC/WebP up to 15 MB, max 40 files", async () => {
  const ref = (await http(`${API}/public/listings`)).json[0].reference;
  const t = photoToken(ref, Math.floor(Date.now() / 1000) + 3600);
  const ask = (files) => apiJson("/photos/upload-url", { ref, t, files });
  for (const [type, size] of [["image/gif", 1000], ["application/pdf", 1000], ["text/html", 10], ["image/svg+xml", 500], ["image/jpeg", 15 * 1048576 + 1], ["image/jpeg", 0]]) {
    const r = await ask([{ name: "x", type, size }]);
    assert(r.status === 400, `${type} ${size} B accepted (${r.status})`);
  }
  const many = await ask(Array.from({ length: 41 }, () => ({ name: "x.jpg", type: "image/jpeg", size: 1000 })));
  assert(many.status === 400, `41 files accepted (${many.status})`);
  const ok = await ask(["image/jpeg", "image/png", "image/heic", "image/webp"].map((type) => ({ name: "x", type, size: 1000 })));
  assert(ok.status === 200 && ok.json.uploads.every((u) => u.key.startsWith(`incoming/${ref}/`) && u.url.includes("X-Amz-Signature")), `allowed types: ${ok.status}`);
  return "gif/pdf/html/svg, 15 MB+1, 0 B and 41 files refused; nothing uploaded";
});

await test("Photos bucket isn't publicly readable or listable", async () => {
  for (const p of ["", "photos/", "incoming/"]) {
    const r = await http(`https://${PHOTOS_BUCKET}.s3.${REGION}.amazonaws.com/${p}${p ? "x.jpg" : ""}`);
    assert(r.status === 403, `direct S3 /${p}: ${r.status}`);
  }
});

// ---------- End-to-end (temporary records) ----------
// These create records named "[regression] …" and delete them at the end, even when a check fails.
// Skip them with --read-only.
if (!READ_ONLY) {
  group("End-to-end (temporary records, deleted afterwards)");
  const tag = `[regression] ${new Date().toISOString().slice(0, 16)}`;
  const create = (sobject, values) => sfJson(["data", "create", "record", "-s", sobject, "-v", values]).result.id;
  const update = (sobject, id, values) => sfJson(["data", "update", "record", "-s", sobject, "-i", id, "-v", values]);
  const remove = (sobject, id) => sfJson(["data", "delete", "record", "-s", sobject, "-i", id], { allowFail: true });

  await test("Flows: property edit re-queues ads; signed deal reserves, closed rental rents", () => {
    const made = []; // [sobject, id], deleted in reverse order
    try {
      const account = create("Account", `Name='${tag} owner'`);
      made.push(["Account", account]);
      // Status Draft and no portals ticked keep it out of the website, feeds and portal sync
      const property = create("Asset", `Name='${tag} property' AccountId=${account} Status=Draft`);
      made.push(["Asset", property]);
      const asset = create("Asset", `Name='${tag} ad' AccountId=${account} ParentId=${property} Portal__c=Website Status=Draft Sync_Status__c=Synced`);
      made.push(["Asset", asset]);

      // Flow 1: Property_Change_Marks_Publications_Pending
      update("Asset", property, `Description='edited by regression test'`);
      const sync = soql(`SELECT Sync_Status__c FROM Asset WHERE Id = '${asset}'`)[0].Sync_Status__c;
      assert(sync === "Pending", `after a property edit the ad is "${sync}", expected Pending`);

      // Flow 2: Deal_Stage_Updates_Property_Status
      const checks = ["Tenant ID and NIF verified", "Income proof received", "Employment confirmed", "Effort rate acceptable",
        "Guarantor or rent insurance", "Previous landlord reference", "Deposit and first rent received",
        "Lease registered at Finanças", "Inventory and meter readings signed"].join(";");
      const deal = create("Opportunity", `Name='${tag} deal' AccountId=${account} Property__c=${property} StageName='New Enquiry' ` +
        `CloseDate=${new Date().toISOString().slice(0, 10)} Deal_Type__c=Rental Rental_Checks__c='${checks}'`);
      made.push(["Opportunity", deal]);
      const status = () => soql(`SELECT Status FROM Asset WHERE Id = '${property}'`)[0].Status;
      update("Opportunity", deal, "StageName='Contract Signed'");
      assert(status() === "Reserved", `Contract Signed → property "${status()}", expected Reserved`);
      update("Opportunity", deal, "StageName='Closed Won'");
      assert(status() === "Rented", `Closed Won (rental) → property "${status()}", expected Rented`);
      return "Pending → Reserved → Rented";
    } finally {
      const left = made.reverse().filter(([o, id]) => remove(o, id).status !== 0);
      if (left.length) throw new Error(`could not delete: ${left.map(([o, id]) => `${o} ${id}`).join(", ")}`);
    }
  });

  await test("Onboarding counts sale and rent items separately", () => {
    let account, property;
    try {
      account = create("Account", `Name='${tag} onboarding owner'`);
      property = create("Asset", `Name='${tag} onboarding' AccountId=${account} Status=Draft Listing_Type__c=Sale`);
      const open = () => (soql(`SELECT Missing_for_Portals__c FROM Asset WHERE Id = '${property}'`)[0].Missing_for_Portals__c || "").match(/Onboarding checklist: (\d+) open/)?.[1] ?? "0";
      assert(open() === "12", `new sale property: ${open()} open, expected 12 (7 common + 5 sale)`);
      update("Asset", property, "Onboarding_Checks__c='Owner ID and NIF checked;Caderneta Predial received;Landlord IBAN'");
      assert(open() === "10", `sale with 2 common + 1 rent item: ${open()} open, expected 10 (rent items don't count)`);
      update("Asset", property, "Listing_Type__c=Rent");
      assert(open() === "9", `same items as rent: ${open()} open, expected 9`);
      update("Asset", property, "Onboarding_Checks__c='Owner ID and NIF checked;Mediation contract signed;Caderneta Predial received;" +
        "Energy certificate received;Usage licence received;Property visited and measured;At least 6 photos uploaded;" +
        "Landlord IBAN;Condominium rules;Inventory of contents;Utility contracts and meter readings;Multi-risk insurance'");
      assert(open() === "0", `rent with every item: ${open()} open, expected 0`);
      return "sale 12 → 10, rent 9 → 0";
    } finally {
      const left = [["Asset", property], ["Account", account]].filter(([o, id]) => id && remove(o, id).status !== 0);
      if (left.length) throw new Error(`could not delete: ${left.map(([o, id]) => `${o} ${id}`).join(", ")}`);
    }
  });

  await test("Meet me booking creates Lead + Event for the lead owner", async () => {
    let leadId, eventId;
    try {
      const ref = (await http(`${API}/public/listings`)).json[0]?.reference;
      const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      const email = `regression-${Date.now()}@example.com`; // unique, so a new Lead is created
      const r = await http(`${API}/meet`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ firstName: "Regression", lastName: tag, email, when: `${day}T10:00`, channel: "video", listingRef: ref, message: "Automated test, deleted afterwards" }),
      });
      ({ leadId, eventId } = r.json || {});
      assert(r.status === 201 && leadId && eventId, `status ${r.status}: ${r.text.slice(0, 160)}`);
      assert(r.json.ics?.includes("BEGIN:VCALENDAR"), "no .ics invite returned");
      const lead = soql(`SELECT OwnerId, LeadSource, Property_of_Interest__r.Reference__c FROM Lead WHERE Id = '${leadId}'`)[0];
      const ev = soql(`SELECT OwnerId, WhoId, StartDateTime, Location FROM Event WHERE Id = '${eventId}'`)[0];
      assert(lead.LeadSource === "Website", `Lead Source "${lead.LeadSource}"`);
      assert(!ref || lead.Property_of_Interest__r?.Reference__c === ref, `Property of Interest not set to ${ref}`);
      assert(ev.WhoId === leadId, "event not linked to the lead");
      assert(ev.OwnerId === lead.OwnerId, "event not in the lead owner's calendar");
      assert(/^Video/.test(ev.Location || ""), `location "${ev.Location}"`);
      return `${ref || "no listing"}, ${r.json.whenText}`;
    } finally {
      const left = [["Event", eventId], ["Lead", leadId]].filter(([o, id]) => id && remove(o, id).status !== 0);
      if (left.length) throw new Error(`could not delete: ${left.map(([o, id]) => `${o} ${id}`).join(", ")}`);
    }
  });

  // Uses a published website property with no photos yet, so the feed check is real; removed afterwards.
  await test("Photos: link → upload → approve → CloudFront, feed, public API (EXIF stripped); cleaned up", async () => {
    const published = (await http(`${API}/public/listings`)).json;
    const target = published.find((l) => !l.photos && l.status === "Published"); // the feed has Published only, not Reserved
    if (!target) return "skipped: every website property already has photos";
    const ref = target.reference;
    let keys = [], approved = [];
    try {
      const link = await admin("/photos/link", { ref, days: 1 });
      assert(link.status === 200 && link.json.url.startsWith(`${SITE}/upload.html?ref=${ref}&t=`), `link ${link.status}: ${link.text.slice(0, 120)}`);
      const t = tokenOf(link.json.url);
      assert((await apiJson(`/photos/session?ref=${ref}&t=${encodeURIComponent(t)}`)).status === 200, "fresh link refused");

      // The presigned URL is bound to the declared size and type
      const r = await apiJson("/photos/upload-url", { ref, t, files: [{ name: "a.jpg", type: "image/jpeg", size: TEST_JPEG.length }] });
      const wrongSize = await http(r.json.uploads[0].url, { method: "PUT", headers: r.json.uploads[0].headers, body: Buffer.concat([TEST_JPEG, Buffer.alloc(10)]) });
      assert(wrongSize.status === 403, `PUT with another size: ${wrongSize.status}`);
      const wrongType = await http(r.json.uploads[0].url, { method: "PUT", headers: { "content-type": "text/html" }, body: TEST_JPEG });
      assert(wrongType.status === 403, `PUT with another type: ${wrongType.status}`);

      keys = await uploadTestPhotos(ref, t, 1);
      const inc = await admin(`/photos/incoming?ref=${ref}`);
      const mine = inc.json.incoming.find((p) => p.key === keys[0]);
      assert(mine, "upload not listed in incoming");
      assert((await http(mine.previewUrl)).status === 200, "preview link doesn't open");
      assert((await http(`${SITE}/${keys[0]}`)).status === 404, "incoming/ reachable through the website");

      const ap = await admin("/photos/approve", { ref, keys });
      assert(ap.status === 200 && ap.json.approved.length === 1, `approve ${ap.status}: ${ap.text.slice(0, 200)}`);
      approved = ap.json.approved.map((a) => a.name);
      assert(approved[0] === "01.jpg", `first photo named ${approved[0]}`);

      const img = await fetch(`${SITE}/photos/${ref}/01.jpg`);
      const bytes = Buffer.from(await img.arrayBuffer());
      assert(img.status === 200 && img.headers.get("content-type") === "image/jpeg", `CloudFront 01.jpg: ${img.status} ${img.headers.get("content-type")}`);
      assert(bytes[0] === 0xff && bytes[1] === 0xd8, "not a JPEG");
      assert(!bytes.includes(Buffer.from("GPS-TEST")) && !bytes.includes(Buffer.from("Exif")), "published photo still has EXIF / GPS data");
      const idx = await http(`${SITE}/photos/${ref}/index.json`);
      assert(idx.status === 200 && idx.json?.cover === "01.jpg", `index.json ${idx.status}`);
      assert((await http(`https://${PHOTOS_BUCKET}.s3.${REGION}.amazonaws.com/photos/${ref}/01.jpg`)).status === 403, "approved photo readable straight from S3");

      const url = `${SITE}/photos/${ref}/01.jpg`;
      const pub = (await http(`${API}/public/listings`)).json.find((l) => l.reference === ref);
      assert(pub?.cover === url, `public API cover: ${pub?.cover}`);
      const feed = await http(`${API}/feed/website.xml?token=${FEED}`);
      assert(feed.text.includes(`<url>${url}</url>`), "website feed has no photo URL");
      assert(!(await admin(`/photos/incoming?ref=${ref}`)).json.incoming.some((p) => p.key === keys[0]), "approved upload still in incoming");
      return `${ref}: ${bytes.length} B JPEG live, in feed + public API`;
    } finally {
      const rm = await admin("/photos/remove", { ref, names: approved, incoming: keys });
      const after = await admin(`/photos/incoming?ref=${ref}`);
      if (rm.status !== 200 && (approved.length || keys.length)) throw new Error(`cleanup failed: ${rm.status} ${rm.text.slice(0, 120)}`);
      if (after.json?.published) throw new Error(`cleanup: ${ref} still has published photos`);
    }
  });

  await test("Photos: 6 approved photos tick the onboarding item; removing them doesn't untick", async () => {
    const ref = `REGTEST-${Date.now().toString(36).toUpperCase()}`;
    let account, property, keys = [], approved = [];
    try {
      const type = soql("SELECT Id FROM Product2 WHERE Family = 'Property' LIMIT 1")[0].Id;
      account = create("Account", `Name='${tag} photos owner'`);
      // Draft, no portals: never in the website, feeds or sync
      property = create("Asset", `Name='${tag} photos' AccountId=${account} Product2Id=${type} Reference__c=${ref} Status=Draft Onboarding_Checks__c='Owner ID and NIF checked'`);
      const t = tokenOf((await admin("/photos/link", { ref })).json.url);
      keys = await uploadTestPhotos(ref, t, 6);
      const five = await admin("/photos/approve", { ref, keys: keys.slice(0, 5) });
      assert(five.status === 200 && five.json.salesforce.onboarding === "unchanged", `5 photos: ${five.text.slice(0, 160)}`);
      approved.push(...five.json.approved.map((a) => a.name));
      const six = await admin("/photos/approve", { ref, keys: keys.slice(5), cover: keys[5] });
      assert(six.status === 200, `6th photo: ${six.status} ${six.text.slice(0, 160)}`);
      approved.push(...six.json.approved.map((a) => a.name));
      assert(six.json.index.cover === "06.jpg", `cover ${six.json.index.cover}, expected 06.jpg`);
      const checks = () => soql(`SELECT Onboarding_Checks__c FROM Asset WHERE Id = '${property}'`)[0].Onboarding_Checks__c || "";
      assert(checks().split(";").includes("At least 6 photos uploaded") && checks().includes("Owner ID and NIF checked"), `after 6 photos: "${checks()}"`);
      const rm = await admin("/photos/remove", { ref, names: ["01.jpg"] });
      assert(rm.status === 200 && /only 5 photos/.test(rm.json.salesforce.onboarding), `remove: ${rm.text.slice(0, 160)}`);
      approved = approved.filter((n) => n !== "01.jpg");
      assert(checks().includes("At least 6 photos uploaded"), "item unticked automatically");
      return `${ref}: ticked at 6, kept at 5 (agent warned)`;
    } finally {
      if (approved.length || keys.length) await admin("/photos/remove", { ref, names: approved, incoming: keys }).catch(() => {});
      const left = [["Asset", property], ["Account", account]].filter(([o, id]) => id && remove(o, id).status !== 0);
      if (left.length) throw new Error(`could not delete: ${left.map(([o, id]) => `${o} ${id}`).join(", ")}`);
    }
  });
}

// ---------- Infrastructure ----------
group("AWS");

await test("Secrets set (Salesforce consumer key is not the placeholder)", () => {
  const v = secret("sf-client-id");
  assert(v && v !== "not-set", "sf-client-id is still the placeholder");
});

await test("Sync schedule enabled", () => {
  const name = aws(["cloudformation", "describe-stack-resource", "--stack-name", API_STACK, "--logical-resource-id", "SyncSchedule", "--query", "StackResourceDetail.PhysicalResourceId", "--output", "text"]);
  const rule = JSON.parse(aws(["events", "describe-rule", "--name", name]));
  assert(rule.State === "ENABLED", `rule ${rule.State}`);
  return rule.ScheduleExpression;
});

await test("Scheduled sync ran in the last 30 minutes without errors", () => {
  const since = Date.now() - 30 * 60_000;
  const out = JSON.parse(aws(["logs", "filter-log-events", "--log-group-name", `/aws/lambda/${API_STACK}`, "--start-time", String(since), "--filter-pattern", '"sync"', "--output", "json"]));
  const runs = out.events.map((e) => e.message).filter((m) => m.includes('"sync"'));
  assert(runs.length > 0, "no sync run logged in the last 30 minutes");
  const last = JSON.parse(runs.at(-1).slice(runs.at(-1).indexOf("{")));
  assert(!last.sync.errors, `last run had ${last.sync.errors} errors: ${JSON.stringify(last.sync.results.filter((r) => r.error)).slice(0, 200)}`);
  return `${runs.length} runs, last: ${last.sync.planned} planned`;
});

// ---------- Website ----------
group("Website");

await test("Pages load", async () => {
  for (const p of ["/", "/imoveis.html", "/imovel.html?ref=CD-2026-028", "/servicos.html", "/upload.html", "/assets/app.js", "/assets/upload.js", "/assets/styles.css", "/config.js"]) {
    const r = await http(`${SITE}${p}`);
    assert(r.status === 200, `${p}: ${r.status}`);
  }
});

await test("Upload page is not indexed", async () => {
  const r = await http(`${SITE}/upload.html`);
  assert(/<meta name="robots" content="noindex/.test(r.text), "upload.html has no robots noindex");
});

await test("Security headers", async () => {
  const r = await http(`${SITE}/`);
  for (const h of ["strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy"]) assert(r.headers.get(h), `missing ${h}`);
});

await test("S3 bucket isn't publicly readable", async () => {
  const r = await http(`https://${BUCKET}.s3.${REGION}.amazonaws.com/index.html`);
  assert(r.status === 403, `direct S3 access returned ${r.status}`);
});

await test("Site points at this API", async () => {
  const r = await http(`${SITE}/config.js`);
  assert(r.text.includes(API), "config.js doesn't contain the API URL");
});

await test("Snapshot data matches Salesforce", async () => {
  const l = await http(`${SITE}/data/listings.json`);
  const s = await http(`${SITE}/data/services.json`);
  assert(Array.isArray(l.json) && l.json.length > 0, "listings.json empty");
  assert(Array.isArray(s.json) && s.json.every((x) => x.payUrl), "services.json missing payment links");
  const live = (await http(`${API}/public/listings`)).json.length;
  assert(l.json.length === live, `snapshot has ${l.json.length} listings, live API ${live} (redeploy the site)`);
  return `${l.json.length} listings, ${s.json.length} services`;
});

await test("Payment links open", async () => {
  const s = (await http(`${SITE}/data/services.json`)).json;
  for (const x of s) {
    const r = await http(x.payUrl, { redirect: "follow" });
    assert(r.status === 200, `${x.name}: ${r.status}`);
  }
  return `${s.length} links`;
});

// ---------- summary ----------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `, ${failed.length} failed:` : ""}`);
for (const f of failed) console.log(`  - [${f.section}] ${f.name}: ${f.error}`);
process.exit(failed.length ? 1 : 0);
