#!/usr/bin/env node
// Delete the Casa Douro demo data so seed.mjs can run again.
//
//   node scripts/seed/reset.mjs --org SSuiteRealEstate --yes
//
// Deletes ALL Assets, Opportunities, Leads, Contacts, Accounts and Products in the org
// (plus their price book entries). Only use it on a demo org.
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const org = args[args.indexOf("--org") + 1];
if (!org || args.indexOf("--org") === -1 || !args.includes("--yes")) {
  console.error("Usage: node scripts/seed/reset.mjs --org <alias> --yes   (deletes all demo records)");
  process.exit(1);
}

const sf = (...a) => JSON.parse(execFileSync("sf", [...a, "--target-org", org, "--json"], { encoding: "utf8", maxBuffer: 1 << 26 }));

const ORDER = ["Asset", "Opportunity", "Lead", "Contact", "PricebookEntry", "Product2", "Account"];
for (const sobject of ORDER) {
  const where = sobject === "PricebookEntry" ? " WHERE Pricebook2.IsStandard = true" : "";
  const ids = sf("data", "query", "--query", `SELECT Id FROM ${sobject}${where}`).result.records.map((r) => r.Id);
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200).join(",");
    const res = sf("api", "request", "rest", `/services/data/v62.0/composite/sobjects?ids=${batch}&allOrNone=false`, "--method", "DELETE");
    const failed = (res.result || []).filter((r) => !r.success);
    if (failed.length) console.warn(`${sobject}: ${failed.length} not deleted`, failed[0]?.errors?.[0]?.message);
  }
  console.log(`${sobject}: ${ids.length} deleted`);
}
