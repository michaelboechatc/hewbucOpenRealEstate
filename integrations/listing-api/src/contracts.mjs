// Mediation contract e-signature with altaFlow (docs/e-signature.md, Option B).
//
//   1. Agent: Quick Action "Send mediation contract" on the property → Task (Subject below, Not Started)
//   2. Scheduled run (every 15 min): each Not Started Task → altaFlow flow pre-filled from the property
//      and its owner → Task In Progress, Description holds the flow id and the agent's signing link
//   3. Agent signs in altaFlow, then the owner (invited by altaFlow)
//   4. POST /webhooks/altaflow?token=… (bot "Send webhook on documents completion"), or the safety net
//      in the scheduled run for Tasks In Progress for more than a day:
//      check the flow with the API → PDF to S3 contracts/<ref>/ → File on the property → tick
//      "Mediation contract signed" → Task Completed
//
// No new Salesforce fields: the Task carries the state, the Description carries the flow id.
// The owner's NIF and ID number are typed in altaFlow and exist only in the signed PDF.
import { soqlString } from "./salesforce.mjs";
import { PROPERTY_WHERE } from "./listings.mjs";
import { altaflow, altaflowConfigured, flowCompleted, flowTemplateId } from "./altaflow.mjs";

export const TASK_SUBJECT = "Send mediation contract";
export const MEDIATION_CHECK = "Mediation contract signed"; // value of Asset.Onboarding_Checks__c
const FLOW_LINE = /altaFlow flow: (\S+)/;
const MAX_PER_RUN = 10; // keeps a run well inside the Lambda timeout and altaFlow's 150 req/min

// The AWS SDK ships with the Lambda runtime but isn't installed locally: load it only when used,
// so the unit tests (test/contracts.test.mjs) run without it.
let s3 = null;
async function defaultPut(key, body) {
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
  s3 ??= new S3Client({});
  return s3.send(new PutObjectCommand({ Bucket: process.env.PHOTOS_BUCKET, Key: key, Body: body, ContentType: "application/pdf" }));
}

// Pre-fill field names in the altaFlow template. Not yet verified: must match the template's field names.
export function contractFields(property, owner, agency) {
  return {
    agency_name: agency?.name,
    agency_ami: agency?.ami,
    property_ref: property.Reference__c,
    property_title: property.Name,
    property_address: property.Address__c,
    property_zone: property.Zone__c,
    property_typology: property.Product2?.Typology__c,
    property_area_m2: property.Net_Area__c,
    asking_price_eur: property.Price,
    listing_type: property.Listing_Type__c,
    owner_name: owner.Name,
    owner_email: owner.Email,
    owner_phone: owner.Phone,
  };
}

async function readProperty(sf, id) {
  const rows = await sf.query(
    `SELECT Id, Name, Reference__c, Address__c, Zone__c, Net_Area__c, Price, Listing_Type__c, Onboarding_Checks__c, AccountId, Product2.Typology__c FROM Asset WHERE ${PROPERTY_WHERE} AND Id = ${soqlString(id)} LIMIT 1`
  );
  return rows[0] || null;
}

async function readOwner(sf, accountId) {
  if (!accountId) return null;
  const rows = await sf.query(
    `SELECT Id, Name, Email, Phone FROM Contact WHERE AccountId = ${soqlString(accountId)} AND Email != null ORDER BY CreatedDate LIMIT 1`
  );
  return rows[0] || null;
}

const openTasks = (sf, status, extra = "") =>
  sf.query(
    `SELECT Id, WhatId, Description, LastModifiedDate FROM Task WHERE Subject = ${soqlString(TASK_SUBJECT)} AND Status = ${soqlString(status)}${extra} ORDER BY CreatedDate LIMIT ${MAX_PER_RUN}`
  );

// Step 2: start a flow for every new request
export async function sendPendingContracts(sf, af, agency) {
  const out = [];
  for (const t of await openTasks(sf, "Not Started")) {
    const fail = async (why) => {
      await sf.update("Task", t.Id, { Description: `Not sent: ${why}` });
      out.push({ task: t.Id, error: why });
    };
    const property = await readProperty(sf, t.WhatId);
    if (!property) { await fail("the Task must be related to a property."); continue; }
    const owner = await readOwner(sf, property.AccountId);
    if (!owner) { await fail("the owner (Account) needs a contact with an email address."); continue; }
    try {
      const { flowId, signingLink } = await af.createFlow(contractFields(property, owner, agency));
      await sf.update("Task", t.Id, {
        Status: "In Progress",
        Description: `altaFlow flow: ${flowId}\nSign here first: ${signingLink || "(open the flow in altaFlow)"}\nOwner: ${owner.Name} <${owner.Email}>`,
      });
      out.push({ task: t.Id, property: property.Reference__c, flowId });
    } catch (e) {
      await fail(`altaFlow refused the request (${e.message.slice(0, 200)}). Fix and set the Task back to Not Started.`);
    }
  }
  return out;
}

// Step 4: one completed flow → PDF in S3 and Salesforce, checklist ticked, Task closed. Safe to repeat.
export async function completeContract(sf, af, cfg, flowId, { put = defaultPut, now = new Date() } = {}) {
  const flow = await af.getFlow(flowId);
  const tpl = flowTemplateId(flow);
  if (tpl && tpl !== cfg.templateId) return { flowId, ignored: "not from the mediation template" };
  if (!flowCompleted(flow)) return { flowId, ignored: "flow not completed yet" };

  // Description is a long text field, which SOQL can't filter on: match the flow id here
  const task = (await sf.query(
    `SELECT Id, WhatId, Description FROM Task WHERE Subject = ${soqlString(TASK_SUBJECT)} AND Status = 'In Progress' ORDER BY CreatedDate LIMIT 200`
  )).find((t) => FLOW_LINE.exec(t.Description || "")?.[1] === flowId);
  if (!task) return { flowId, ignored: "no open Task for this flow (already done, or unknown)" };

  const property = await readProperty(sf, task.WhatId);
  if (!property) return { flowId, error: "the Task's property no longer exists" };

  const day = now.toISOString().slice(0, 10);
  const docs = await af.downloadSignedPdf(flowId);
  const files = [];
  for (const [i, d] of docs.entries()) {
    const name = `mediacao-${property.Reference__c}-${day}${docs.length > 1 ? `-${i + 1}` : ""}.pdf`;
    await put(`contracts/${property.Reference__c}/${name}`, d.pdf);
    const existing = await sf.query(
      `SELECT Id FROM ContentVersion WHERE FirstPublishLocationId = ${soqlString(property.Id)} AND PathOnClient = ${soqlString(name)} LIMIT 1`
    );
    if (!existing.length) {
      await sf.create("ContentVersion", {
        Title: name.replace(/\.pdf$/, ""), PathOnClient: name, VersionData: d.pdf.toString("base64"), FirstPublishLocationId: property.Id,
      });
    }
    files.push(name);
  }

  const checks = (property.Onboarding_Checks__c || "").split(";").filter(Boolean);
  if (!checks.includes(MEDIATION_CHECK)) {
    await sf.update("Asset", property.Id, { Onboarding_Checks__c: [...checks, MEDIATION_CHECK].join(";") });
  }
  await sf.update("Task", task.Id, {
    Status: "Completed",
    ActivityDate: day,
    Description: `${task.Description}\nSigned on ${day}. PDF: ${files.join(", ")} (Files on the property).`,
  });
  return { flowId, property: property.Reference__c, files };
}

// Safety net: flows whose webhook never arrived
export async function checkStaleContracts(sf, af, cfg, opts) {
  const out = [];
  for (const t of await openTasks(sf, "In Progress", " AND LastModifiedDate < YESTERDAY")) {
    const flowId = FLOW_LINE.exec(t.Description || "")?.[1];
    if (!flowId) continue;
    try {
      out.push(await completeContract(sf, af, cfg, flowId, opts));
    } catch (e) {
      out.push({ flowId, error: e.message.slice(0, 300) });
    }
  }
  return out;
}

// Called by the 15-minute schedule
export async function runContracts(sf, cfg, { af = null, put } = {}) {
  if (!altaflowConfigured(cfg.altaflow)) return { skipped: "altaflow-config not set" };
  const client = af || altaflow(cfg.altaflow);
  return {
    sent: await sendPendingContracts(sf, client, cfg.agency),
    completed: await checkStaleContracts(sf, client, cfg.altaflow, { put }),
  };
}
