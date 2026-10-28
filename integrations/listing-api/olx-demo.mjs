#!/usr/bin/env node
// Walk through every Imovirtual (OLX) operation on one test advert and print each request,
// response and webhook notification. Made for the screenshots OLX asks for before approval.
//
//   node integrations/listing-api/olx-demo.mjs connect            # prints the "connect account" link
//   node integrations/listing-api/olx-demo.mjs all CD-2026-028    # publish → get → update → deactivate → activate → delete
//   node integrations/listing-api/olx-demo.mjs <step> CD-2026-028 # one step: publish | get | update | deactivate | activate | delete | status
//   node integrations/listing-api/olx-demo.mjs list               # every advert on the account
//
// Reads the API URL and keys from AWS (AWS_PROFILE, default "default"; REGION, default eu-central-1).
// OLX test account rules: [qatest-mercury] titles, at most 5 active adverts, delete within 2 days.
import { execFileSync } from "node:child_process";

const PROFILE = process.env.AWS_PROFILE || "default";
const REGION = process.env.REGION || "eu-central-1";
const STACK = "casa-douro-listing-api";
const SSM = "/casa-douro/listing-api";
const [step = "help", ref = "CD-2026-028"] = process.argv.slice(2);

const aws = (args) => execFileSync("aws", ["--profile", PROFILE, "--region", REGION, ...args], { encoding: "utf8" }).trim();
const secret = (n) => aws(["ssm", "get-parameter", "--with-decryption", "--name", `${SSM}/${n}`, "--query", "Parameter.Value", "--output", "text"]);
const API = aws(["cloudformation", "describe-stacks", "--stack-name", STACK, "--query", "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue", "--output", "text"]).replace(/\/$/, "");
const KEY = secret("api-key");

const c = { dim: "\x1b[2m", bold: "\x1b[1m", green: "\x1b[32m", red: "\x1b[31m", cyan: "\x1b[36m", off: "\x1b[0m" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Lisbon" });

async function call(method, path) {
  const res = await fetch(`${API}${path}`, { method, headers: { "x-api-key": KEY } });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function show(title, r) {
  console.log(`\n${c.bold}${c.cyan}━━ ${title}${c.off}  ${c.dim}${stamp()} Lisbon${c.off}`);
  if (r.body.request) {
    console.log(`${c.bold}Request  ${r.body.request.method} https://api.olxgroup.com${r.body.request.path}${c.off}`);
    if (r.body.request.body) console.log(c.dim + JSON.stringify(r.body.request.body, null, 2) + c.off);
  }
  const ok = r.status < 300;
  console.log(`${c.bold}${ok ? c.green : c.red}Response ${r.status}${c.off}`);
  console.log(JSON.stringify(r.body.response ?? r.body, null, 2));
  if (r.body.publication) console.log(`${c.bold}Salesforce${c.off} ${JSON.stringify(r.body.publication)}`);
  if (!ok) process.exitCode = 1;
  return ok;
}

// Webhook notifications the Lambda logged since `since`
function webhooks(since) {
  const out = JSON.parse(aws(["logs", "filter-log-events", "--log-group-name", `/aws/lambda/${STACK}`, "--start-time", String(since), "--filter-pattern", '"olxEvent"', "--output", "json"]));
  return out.events.map((e) => JSON.parse(e.message.slice(e.message.indexOf("{"))));
}

// Wait for OLX's webhook for this step and show what changed in Salesforce
async function waitFor(since, expect, timeoutMs = 5 * 60_000) {
  process.stdout.write(`${c.dim}Waiting for OLX webhook (${expect.join(" / ")})`);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(10_000);
    process.stdout.write(".");
    const evs = webhooks(since).filter((e) => expect.some((x) => e.olxEvent?.startsWith(x)));
    if (evs.length) {
      console.log(c.off);
      for (const e of evs) {
        const bad = /_error$/.test(e.olxEvent);
        console.log(`${c.bold}${bad ? c.red : c.green}Webhook  ${e.olxEvent}${c.off}  code=${e.code ?? "-"}  advert=${e.objectId}`);
        if (e.url) console.log(`         url=${e.url}`);
        if (e.error) console.log(`         error=${JSON.stringify(e.error)}`);
        console.log(`         Salesforce: ${JSON.stringify(e.result)}`);
      }
      const s = await call("GET", `/olx/adverts/${encodeURIComponent(ref)}`);
      if (s.body.publication) console.log(`${c.bold}Portal Publication in Salesforce${c.off} ${JSON.stringify(s.body.publication)}`);
      return !evs.some((e) => /_error$/.test(e.olxEvent));
    }
  }
  console.log(`${c.off}\n${c.red}No webhook after ${timeoutMs / 60000} min.${c.off} Check the OLX app's notification URL and subscriptions.`);
  return false;
}

const STEPS = {
  publish: { title: `1. Publish advert (POST) · ${ref}`, method: "POST", path: `/olx/adverts/${ref}/publish`, expect: ["advert_posted"] },
  get: { title: `2. Get advert metadata (GET) · ${ref}`, method: "GET", path: `/olx/adverts/${ref}` },
  update: { title: `3. Update advert (PUT) · ${ref}`, method: "POST", path: `/olx/adverts/${ref}/update`, expect: ["advert_put"] },
  deactivate: { title: `4. Deactivate advert · ${ref}`, method: "POST", path: `/olx/adverts/${ref}/deactivate`, expect: ["advert_deactivated", "advert_state_changed"] },
  activate: { title: `5. Activate advert · ${ref}`, method: "POST", path: `/olx/adverts/${ref}/activate`, expect: ["advert_activated", "advert_state_changed"] },
  delete: { title: `6. Delete advert (DELETE) · ${ref}`, method: "DELETE", path: `/olx/adverts/${ref}`, expect: ["advert_deleted"] },
};

async function runStep(name) {
  const s = STEPS[name];
  const since = Date.now() - 5_000;
  const ok = show(s.title, await call(s.method, s.path));
  if (!ok) return false;
  return s.expect ? waitFor(since, s.expect) : true;
}

if (step === "connect") {
  console.log(`Open this link, log in with the OLX test agency account and accept:\n\n  ${API}/oauth/imovirtual/start?token=${secret("feed-token")}\n`);
  console.log("The page should end with \"Imovirtual ligada\". The login code is valid for 60 seconds, so finish the login in one go.");
} else if (step === "list") {
  show("Adverts on the Imovirtual account (GET /advert/v1/meta)", await call("GET", "/olx/adverts"));
} else if (step === "status") {
  show(`Advert status · ${ref}`, await call("GET", `/olx/adverts/${ref}`));
} else if (step === "all") {
  for (const name of Object.keys(STEPS)) {
    if (!(await runStep(name))) {
      console.log(`\n${c.red}Stopped at "${name}".${c.off} Fix and re-run that step: node integrations/listing-api/olx-demo.mjs ${name} ${ref}`);
      break;
    }
    if (name === "publish") await sleep(5_000);
  }
} else if (STEPS[step]) {
  await runStep(step);
} else {
  console.log("Steps: connect | list | all | publish | get | update | deactivate | activate | delete | status   (default property CD-2026-028)");
}
