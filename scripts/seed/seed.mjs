#!/usr/bin/env node
// Load the Casa Douro demo data into a Salesforce org.
//
//   node scripts/seed/seed.mjs --org SSuiteRealEstate
//
// Reads series/01-real-estate/data/*.csv. A column named "ref:<Field>" holds a readable key
// (Account Name or Product Code) that is turned into a lookup to a record loaded earlier.
// Everything is sent with `sf data import tree`, so it runs over the REST API.
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const org = args[args.indexOf("--org") + 1];
if (!org || args.indexOf("--org") === -1) {
  console.error("Usage: node scripts/seed/seed.mjs --org <alias>");
  process.exit(1);
}

const DATA = join(dirname(fileURLToPath(import.meta.url)), "../../series/01-real-estate/data");

// Load order, the sObject for each file, and the field that other files use as the readable key
const FILES = [
  { file: "01-accounts.csv", sobject: "Account", key: "Name" },
  { file: "02-contacts.csv", sobject: "Contact" },
  { file: "03-properties.csv", sobject: "Product2", key: "ProductCode" },
  { file: "04-services.csv", sobject: "Product2", key: "ProductCode", prices: true },
  { file: "05-leads.csv", sobject: "Lead" },
  { file: "06-deals.csv", sobject: "Opportunity" },
  { file: "07-portal-publications.csv", sobject: "Asset" },
];

const NUMERIC = new Set([
  "Price__c", "Gross_Area__c", "Net_Area__c", "Bathrooms__c", "Commission_Pct__c", "Photos_Count__c",
  "Budget__c", "Amount", "Commission_Months__c", "Tenant_Net_Income__c", "Views__c", "Leads_Received__c", "UnitPrice",
]);
const BOOLEAN = new Set(["IsActive", "Usage_License__c"]);

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [header, ...data] = rows;
  return data.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

const sf = (...a) => JSON.parse(execFileSync("sf", [...a, "--target-org", org, "--json"], { encoding: "utf8", maxBuffer: 1 << 26 }));

const pricebookId = sf("data", "query", "--query", "SELECT Id FROM Pricebook2 WHERE IsStandard = true LIMIT 1").result.records[0]?.Id;
if (!pricebookId) throw new Error("No standard price book found");

// Records already in the org are reused, not created again, so the script can be re-run
const query = (soql) => sf("data", "query", "--query", soql).result.records;
const existing = {
  Account: new Map(query("SELECT Id, Name FROM Account").map((r) => [r.Name, r.Id])),
  Product2: new Map(query("SELECT Id, ProductCode FROM Product2 WHERE ProductCode != null").map((r) => [r.ProductCode, r.Id])),
  Contact: new Set(query("SELECT Email FROM Contact WHERE Email != null").map((r) => r.Email.toLowerCase())),
  Lead: new Set(query("SELECT Email FROM Lead WHERE Email != null").map((r) => r.Email.toLowerCase())),
  Opportunity: new Set(query("SELECT Name FROM Opportunity").map((r) => r.Name)),
  Asset: new Set(query("SELECT Portal_Listing_Id__c FROM Asset WHERE Portal_Listing_Id__c != null").map((r) => r.Portal_Listing_Id__c)),
};
const alreadyThere = (spec, row) => {
  if (spec.key) return existing[spec.sobject].get(row[spec.key]);
  const id = { Contact: row.Email?.toLowerCase(), Lead: row.Email?.toLowerCase(), Opportunity: row.Name, Asset: row.Portal_Listing_Id__c }[spec.sobject];
  return existing[spec.sobject].has(id) ? true : null;
};

const refs = {}; // "Account:Família Ferreira" -> "@AccountRef1" (new) or "001..." (existing)
const plan = [];
const out = mkdtempSync(join(tmpdir(), "casa-douro-seed-"));
let n = 0;

for (const spec of FILES) {
  const rows = parseCsv(readFileSync(join(DATA, spec.file), "utf8"));
  const records = [];
  const prices = [];
  let skipped = 0;
  for (const row of rows) {
    const found = alreadyThere(spec, row);
    if (found) {
      if (spec.key) refs[`${spec.sobject}:${row[spec.key]}`] = found;
      skipped++;
      continue;
    }
    const refId = `${spec.sobject}Ref${++n}`;
    const rec = { attributes: { type: spec.sobject, referenceId: refId } };
    for (const [col, raw] of Object.entries(row)) {
      const v = raw.trim();
      if (v === "") continue;
      if (col === "UnitPrice") continue;
      if (col.startsWith("ref:")) {
        const field = col.slice(4);
        const target = field === "AccountId" || field === "Owner__c" ? "Account" : "Product2";
        const ref = refs[`${target}:${v}`];
        if (!ref) throw new Error(`${spec.file}: no ${target} "${v}" loaded before`);
        rec[field] = ref;
      } else if (NUMERIC.has(col)) rec[col] = Number(v);
      else if (BOOLEAN.has(col)) rec[col] = v.toLowerCase() === "true";
      else rec[col] = v;
    }
    if (spec.key) refs[`${spec.sobject}:${row[spec.key]}`] = `@${refId}`;
    records.push(rec);
    if (spec.prices && row.UnitPrice) {
      prices.push({
        attributes: { type: "PricebookEntry", referenceId: `PriceRef${++n}` },
        Pricebook2Id: pricebookId, Product2Id: `@${refId}`, UnitPrice: Number(row.UnitPrice), IsActive: true,
      });
    }
  }
  console.log(`${spec.file}: ${records.length} new ${spec.sobject}, ${skipped} already there${prices.length ? `, ${prices.length} prices` : ""}`);
  if (!records.length) continue;
  const name = spec.file.replace(".csv", ".json");
  writeFileSync(join(out, name), JSON.stringify({ records }, null, 2));
  plan.push({ sobject: spec.sobject, saveRefs: true, resolveRefs: true, files: [name] });
  if (prices.length) {
    const pname = spec.file.replace(".csv", "-prices.json");
    writeFileSync(join(out, pname), JSON.stringify({ records: prices }, null, 2));
    plan.push({ sobject: "PricebookEntry", saveRefs: false, resolveRefs: true, files: [pname] });
  }
}

if (!plan.length) {
  console.log("Nothing to import: everything is already in the org.");
  process.exit(0);
}
writeFileSync(join(out, "plan.json"), JSON.stringify(plan, null, 2));
console.log(`Importing (files in ${out}) ...`);
execFileSync("sf", ["data", "import", "tree", "--plan", join(out, "plan.json"), "--target-org", org], { stdio: "inherit" });
