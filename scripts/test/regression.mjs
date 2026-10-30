#!/usr/bin/env node
// Regression test for the whole kit: Salesforce org, listing API, website, payments.
// Most checks are read-only: write attempts are ones that MUST be refused (validation rules),
// and POSTs are invalid or honeypot requests that create nothing. The "End-to-end" group creates
// temporary "[regression] …" records (account, property, ad, deal, lead, event) and deletes them.
//
//   SF_ORG=starter-demo node scripts/test/regression.mjs              # everything
//   SF_ORG=starter-demo node scripts/test/regression.mjs --read-only  # skip the end-to-end group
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

// ---------- setup ----------
const API = stackOutput(API_STACK, "ApiUrl").replace(/\/$/, "");
const SITE = stackOutput(SITE_STACK, "SiteUrl").replace(/\/$/, "");
const BUCKET = stackOutput(SITE_STACK, "BucketName");
const KEY = secret("api-key");
const FEED = secret("feed-token");
const OLX_SECRET = secret("olx-webhook-secret");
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
  for (const p of ["/", "/imoveis.html", "/imovel.html?ref=CD-2026-028", "/servicos.html", "/assets/app.js", "/assets/styles.css", "/config.js"]) {
    const r = await http(`${SITE}${p}`);
    assert(r.status === 200, `${p}: ${r.status}`);
  }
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
