#!/usr/bin/env node
// Activate the kit's flows. Production orgs (Starter trials included) deploy flows as INACTIVE,
// even when the metadata says <status>Active</status>, so run this once after each deploy.
//
//   node scripts/setup/activate-flows.mjs --org starter-demo
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const org = args.includes("--org") ? args[args.indexOf("--org") + 1] : process.env.SF_ORG;
if (!org) {
  console.error("Usage: node scripts/setup/activate-flows.mjs --org <alias>");
  process.exit(2);
}
const FLOWS = ["Deal_Verification_Checklist", "Property_Onboarding_Checklist", "Deal_Stage_Updates_Property_Status", "Property_Change_Marks_Publications_Pending"];

const sf = (a) => JSON.parse(execFileSync("sf", [...a, "-o", org, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const defs = sf([
  "data", "query", "--use-tooling-api", "-q",
  `SELECT Id, DeveloperName, ActiveVersionId, LatestVersion.VersionNumber FROM FlowDefinition WHERE DeveloperName IN ('${FLOWS.join("','")}')`,
]).result.records;

let failed = 0;
for (const name of FLOWS) {
  const d = defs.find((x) => x.DeveloperName === name);
  if (!d) { console.log(`  missing  ${name} (deploy force-app first)`); failed++; continue; }
  const version = d.LatestVersion.VersionNumber;
  try {
    execFileSync("sf", ["api", "request", "rest", "-o", org, "--method", "PATCH",
      `/services/data/v62.0/tooling/sobjects/FlowDefinition/${d.Id}`,
      "--body", JSON.stringify({ Metadata: { activeVersionNumber: version } })], { stdio: ["ignore", "ignore", "ignore"] });
    console.log(`  active   ${name} (version ${version})`);
  } catch (e) {
    console.log(`  FAILED   ${name}: ${e.message.split("\n")[0]}`);
    failed++;
  }
}
process.exit(failed ? 1 : 0);
