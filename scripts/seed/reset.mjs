#!/usr/bin/env node
// Delete the Casa Douro demo data so seed.mjs can run again.
//
//   node scripts/seed/reset.mjs --org SSuiteRealEstate --yes
//
// Deletes ALL Assets, Opportunities, Leads, Contacts, Accounts and Products in the org
// (plus their price book entries). Only use it on a demo org.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const org = args[args.indexOf("--org") + 1];
if (!org || args.indexOf("--org") === -1 || !args.includes("--yes")) {
  console.error("Usage: node scripts/seed/reset.mjs --org <alias> --yes   (deletes all demo records)");
  process.exit(1);
}

const exec = (a) => execFileSync("sf", [...a, "--target-org", org], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] });
const sf = (...a) => JSON.parse(exec([...a, "--json"]));
const tmp = mkdtempSync(join(tmpdir(), "reset-"));

// Publications (child Assets) before properties
const ORDER = [["Asset", " WHERE ParentId != null"], ["Opportunity"], ["Lead"], ["Contact"], ["Asset"],
  ["PricebookEntry", " WHERE Pricebook2.IsStandard = true"], ["Product2"], ["Account"]];
for (const [sobject, where = ""] of ORDER) {
  const ids = sf("data", "query", "--query", `SELECT Id FROM ${sobject}${where}`).result.records.map((r) => r.Id);
  if (ids.length) {
    const file = join(tmp, `${sobject}.csv`);
    writeFileSync(file, ["Id", ...ids].join("\n") + "\n");
    let res;
    try {
      res = sf("data", "delete", "bulk", "--sobject", sobject, "--file", file, "--wait", "10");
    } catch (e) {
      res = JSON.parse(e.stdout || "{}"); // the CLI exits non-zero when some rows fail
    }
    const failed = res.result?.jobInfo?.numberRecordsFailed ?? (res.status ? ids.length : 0);
    if (failed) console.warn(`${sobject}: ${failed} not deleted`, res.message || "");
  }
  console.log(`${sobject}: ${ids.length} deleted`);
}
rmSync(tmp, { recursive: true, force: true });
