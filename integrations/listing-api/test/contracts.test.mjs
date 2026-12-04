// Unit tests for the altaFlow mediation contract flow. No network, no AWS, no Salesforce:
// Salesforce, altaFlow and S3 are fakes.
//
//   node --test integrations/listing-api/test/contracts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import {
  runContracts, sendPendingContracts, completeContract, checkStaleContracts, TASK_SUBJECT, MEDIATION_CHECK,
} from "../src/contracts.mjs";
import { altaflow, signAssertion, flowCompleted, resetAltaflowSession } from "../src/altaflow.mjs";

const CFG = { orgId: "ORG", templateId: "TPL", documentId: "DOC", clientId: "CID", userId: "UID", privateKey: "x", webhookToken: "t" };
const AGENCY = { name: "Casa Douro Imóveis", ami: "AMI 00000" };
const PDF = Buffer.from("%PDF-1.7 signed");

// In-memory Salesforce with just enough SOQL matching for contracts.mjs
function fakeSf({ tasks = [], assets = [], contacts = [], versions = [] } = {}) {
  const db = { Task: tasks, Asset: assets, Contact: contacts, ContentVersion: versions };
  const writes = [];
  return {
    db, writes,
    async query(soql) {
      if (soql.includes("FROM Task")) {
        const status = /Status = '([^']+)'/.exec(soql)[1];
        const stale = soql.includes("LastModifiedDate < YESTERDAY");
        return db.Task.filter((t) => t.Subject === TASK_SUBJECT && t.Status === status && (!stale || t.stale));
      }
      if (soql.includes("FROM Asset")) return db.Asset.filter((a) => soql.includes(`Id = '${a.Id}'`));
      if (soql.includes("FROM Contact")) return db.Contact.filter((c) => soql.includes(`AccountId = '${c.AccountId}'`) && c.Email);
      if (soql.includes("FROM ContentVersion")) return db.ContentVersion.filter((v) => soql.includes(`'${v.FirstPublishLocationId}'`) && soql.includes(`'${v.PathOnClient}'`));
      throw new Error(`unexpected SOQL: ${soql}`);
    },
    async create(sobject, rec) {
      writes.push(["create", sobject, rec]);
      db[sobject].push({ Id: `new${db[sobject].length}`, ...rec });
      return { id: "new" };
    },
    async update(sobject, id, rec) {
      writes.push(["update", sobject, id, rec]);
      Object.assign(db[sobject].find((r) => r.Id === id), rec);
      return null;
    },
  };
}

const property = () => ({
  Id: "02iP1", Name: "T3 com vista rio", Reference__c: "CD-2026-028", Address__c: "Rua das Flores 10", Zone__c: "Ribeira",
  Net_Area__c: 110, Price: 450000, Listing_Type__c: "Sale", Onboarding_Checks__c: "Energy certificate", AccountId: "001A",
  Product2: { Typology__c: "T3" },
});
const owner = () => ({ Id: "003C", AccountId: "001A", Name: "Rui Costa", Email: "rui@example.com", Phone: "+351 900 000 000" });

function fakeAf({ status = "COMPLETED", template = "TPL" } = {}) {
  const calls = [];
  return {
    calls,
    async createFlow(fields) { calls.push(["createFlow", fields]); return { flowId: "FLOW1", signingLink: "https://sign/agent" }; },
    async getFlow(id) { calls.push(["getFlow", id]); return { id, status, template_id: template }; },
    async downloadSignedPdf(id) { calls.push(["download", id]); return [{ name: "Contrato", pdf: PDF }]; },
  };
}

test("does nothing until altaflow-config is set", async () => {
  const sf = fakeSf();
  assert.deepEqual(await runContracts(sf, { altaflow: null }), { skipped: "altaflow-config not set" });
  assert.equal(sf.writes.length, 0);
});

test("a new request starts a pre-filled flow and puts the flow id on the Task", async () => {
  const sf = fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "Not Started", WhatId: "02iP1" }], assets: [property()], contacts: [owner()] });
  const af = fakeAf();
  const out = await sendPendingContracts(sf, af, AGENCY);
  assert.deepEqual(out, [{ task: "00T1", property: "CD-2026-028", flowId: "FLOW1" }]);
  const fields = af.calls[0][1];
  assert.equal(fields.property_ref, "CD-2026-028");
  assert.equal(fields.owner_email, "rui@example.com");
  assert.equal(fields.property_typology, "T3");
  assert.ok(!("nif" in fields), "owner identifiers are never sent from Salesforce");
  const task = sf.db.Task[0];
  assert.equal(task.Status, "In Progress");
  assert.match(task.Description, /^altaFlow flow: FLOW1\n/);
  assert.match(task.Description, /https:\/\/sign\/agent/);
});

test("an owner without an email address is reported on the Task, and nothing is sent", async () => {
  const sf = fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "Not Started", WhatId: "02iP1" }], assets: [property()], contacts: [{ ...owner(), Email: null }] });
  const af = fakeAf();
  await sendPendingContracts(sf, af, AGENCY);
  assert.equal(af.calls.length, 0);
  assert.equal(sf.db.Task[0].Status, "Not Started");
  assert.match(sf.db.Task[0].Description, /^Not sent: .*email/);
});

test("a completed flow stores the PDF, attaches it, ticks the checklist and closes the Task", async () => {
  const sf = fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "In Progress", WhatId: "02iP1", Description: "altaFlow flow: FLOW1\nSign here first: x" }], assets: [property()] });
  const puts = [];
  const r = await completeContract(sf, fakeAf(), CFG, "FLOW1", { put: async (k, b) => puts.push([k, b]), now: new Date("2026-11-13T10:00:00Z") });
  assert.deepEqual(r.files, ["mediacao-CD-2026-028-2026-11-13.pdf"]);
  assert.equal(puts[0][0], "contracts/CD-2026-028/mediacao-CD-2026-028-2026-11-13.pdf");
  assert.equal(puts[0][1], PDF);
  const cv = sf.db.ContentVersion[0];
  assert.equal(cv.FirstPublishLocationId, "02iP1");
  assert.equal(Buffer.from(cv.VersionData, "base64").toString(), PDF.toString());
  assert.equal(sf.db.Asset[0].Onboarding_Checks__c, `Energy certificate;${MEDIATION_CHECK}`);
  assert.equal(sf.db.Task[0].Status, "Completed");
  assert.equal(sf.db.Task[0].ActivityDate, "2026-11-13");
});

test("a repeated webhook does no harm", async () => {
  const sf = fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "In Progress", WhatId: "02iP1", Description: "altaFlow flow: FLOW1" }], assets: [property()] });
  const opts = { put: async () => {}, now: new Date("2026-11-13T10:00:00Z") };
  await completeContract(sf, fakeAf(), CFG, "FLOW1", opts);
  const writes = sf.writes.length;
  const again = await completeContract(sf, fakeAf(), CFG, "FLOW1", opts);
  assert.match(again.ignored, /no open Task/);
  assert.equal(sf.writes.length, writes);
});

test("a retry after a partial failure doesn't attach the PDF twice", async () => {
  const sf = fakeSf({
    tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "In Progress", WhatId: "02iP1", Description: "altaFlow flow: FLOW1" }],
    assets: [property()],
    versions: [{ Id: "068X", FirstPublishLocationId: "02iP1", PathOnClient: "mediacao-CD-2026-028-2026-11-13.pdf" }],
  });
  await completeContract(sf, fakeAf(), CFG, "FLOW1", { put: async () => {}, now: new Date("2026-11-13T10:00:00Z") });
  assert.equal(sf.writes.filter((w) => w[1] === "ContentVersion").length, 0);
  assert.equal(sf.db.Task[0].Status, "Completed");
});

test("flows that aren't finished, or come from another template, change nothing", async () => {
  const mk = () => fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "In Progress", WhatId: "02iP1", Description: "altaFlow flow: FLOW1" }], assets: [property()] });
  let sf = mk();
  assert.match((await completeContract(sf, fakeAf({ status: "IN_PROGRESS" }), CFG, "FLOW1")).ignored, /not completed/);
  assert.equal(sf.writes.length, 0);
  sf = mk();
  assert.match((await completeContract(sf, fakeAf({ template: "OTHER" }), CFG, "FLOW1")).ignored, /not from the mediation template/);
  assert.equal(sf.writes.length, 0);
});

test("the safety net finishes contracts whose webhook never arrived", async () => {
  const sf = fakeSf({ tasks: [{ Id: "00T1", Subject: TASK_SUBJECT, Status: "In Progress", WhatId: "02iP1", Description: "altaFlow flow: FLOW1", stale: true }], assets: [property()] });
  const out = await checkStaleContracts(sf, fakeAf(), CFG, { put: async () => {} });
  assert.equal(out[0].property, "CD-2026-028");
  assert.equal(sf.db.Task[0].Status, "Completed");
});

test("JWT assertion: RS256, signed with our key, claims as altaFlow requires", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const jwt = signAssertion({ clientId: "CID", userId: "UID", privateKey: pem }, 1_800_000_000);
  const [h, c, s] = jwt.split(".");
  const v = createVerify("RSA-SHA256");
  v.update(`${h}.${c}`);
  assert.ok(v.verify(publicKey, Buffer.from(s, "base64url")));
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(c, "base64url"));
  assert.equal(claims.aud, "CID");
  assert.equal(claims.sub, "UID");
  assert.equal(claims.iss, "oauth.airslate.com");
  assert.equal(claims.exp - claims.iat, 600);
});

test("createFlow sends documents[].fields[] and returns the signing link; logs in again once on 401", async () => {
  resetAltaflowSession();
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cfg = { ...CFG, privateKey: privateKey.export({ type: "pkcs8", format: "pem" }) };
  const seen = [];
  let flowCalls = 0;
  const fetchFn = async (url, init) => {
    seen.push([url, init]);
    if (url.includes("oauth")) return new Response(JSON.stringify({ access_token: `tok${seen.length}`, expires_in: 172800 }));
    flowCalls++;
    if (flowCalls === 1) return new Response("expired", { status: 401 });
    return new Response(JSON.stringify({ id: "FLOW9", share_links: [{ url: "https://sign/x" }] }));
  };
  const r = await altaflow(cfg, { fetchFn }).createFlow({ property_ref: "CD-1", asking_price_eur: 1000 });
  assert.equal(r.flowId, "FLOW9");
  assert.equal(r.signingLink, "https://sign/x");
  const posts = seen.filter(([u]) => u.endsWith("/organizations/ORG/templates/TPL/flows"));
  assert.equal(posts.length, 2);
  assert.deepEqual(JSON.parse(posts[1][1].body), { documents: [{ id: "DOC", fields: [{ name: "property_ref", value: "CD-1" }, { name: "asking_price_eur", value: "1000" }] }] });
  assert.equal(seen.filter(([u]) => u.includes("oauth")).length, 2);
  resetAltaflowSession();
});

test("flowCompleted accepts the likely status spellings only", () => {
  assert.ok(flowCompleted({ status: "completed" }));
  assert.ok(flowCompleted({ completed_at: "2026-11-13" }));
  assert.ok(!flowCompleted({ status: "IN_PROGRESS" }));
  assert.ok(!flowCompleted(null));
});
