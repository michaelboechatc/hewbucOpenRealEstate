// Casa Douro listing API — one Lambda behind a Function URL, plus a 15-minute sync schedule.
//
//   GET  /health                         public
//   GET  /listings[?portal=Imovirtual]   x-api-key   portal-ready listings as JSON
//   GET  /listings/{idOrRef}             x-api-key   one listing
//   GET  /sync/plan                      x-api-key   what the next sync would do (nothing is sent)
//   POST /sync     [{property}]          x-api-key   run the sync now (all, or one property)
//   POST /publish  {property}            x-api-key   same as POST /sync for one property
//   POST /leads    {…lead}               x-api-key   create a Lead (website, email parser, etc.)
//   GET  /feed/{portal}.xml?token=…      feed token  XML feed that portals pull
//   POST /webhooks/{portal}?token=…      feed token  portal events: new lead, ad status / URL
//   POST /webhooks/olx                   x-signature OLX (Imovirtual) notifications, answered at once, processed async
//   GET  /oauth/imovirtual/start?token=… feed token  connect the Imovirtual account (redirects to OLX)
//   *    /olx/adverts[/{ref}[/action]]  x-api-key   Imovirtual advert management (see olx-admin.mjs)
//   GET  /oauth/imovirtual/callback      OLX state   OLX redirects here; the code is exchanged and saved
//   GET  /meet?listing=CD-…              public      "Meet me" page: visitor requests a call
//   GET  /meet/button.js                 public      embeddable "Meet me" button
//   POST /meet                           public      creates Lead + Salesforce Event, returns .ics invite
//   GET  /public/listings, /public/services  public  website data (public fields only, + approved photo URLs)
//   GET  /photos/session, POST /photos/upload-url  upload token  owner sends photos (see photos.mjs)
//   POST /photos/link, GET /photos/incoming, POST /photos/approve, /photos/remove  x-api-key  photo review
//   POST /webhooks/altaflow?token=…     altaFlow token  signed mediation contract (see contracts.mjs)
//
// EventBridge invokes the handler with {"source":"casa-douro.schedule"} to run the sync.
import { timingSafeEqual } from "node:crypto";
import { SSMClient, GetParametersCommand } from "@aws-sdk/client-ssm";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { salesforce, soqlString } from "./salesforce.mjs";
import { readyListings, listingById, toXmlFeed, PORTALS } from "./listings.mjs";
import { slug, portalListingId } from "./portals.mjs";
import { planSync, runSync } from "./sync.mjs";
import { olxConfigured, olxState, olxStateValid, olxAuthorizeUrl, olxExchangeCode, olxSignatureValid, olxEventToAsset, olxUnwrap } from "./olx.mjs";
import { olxAdmin } from "./olx-admin.mjs";
import { meetPage, buttonScript, bookMeeting } from "./meet.mjs";
import { PUBLIC_LISTING_SOQL, PUBLIC_SERVICE_SOQL, toPublicListing, toPublicService, withPublicPhotos } from "./public.mjs";
import { photosOwner, photosAdmin, readIndex } from "./photos.mjs";
import { runContracts, completeContract } from "./contracts.mjs";
import { altaflow, altaflowConfigured } from "./altaflow.mjs";

const ssm = new SSMClient({});
let cfg = null;

const SECRETS = ["sf-private-key", "sf-client-id", "api-key", "feed-token", "imovirtual-credentials", "imovirtual-token", "olx-webhook-secret", "photo-upload-secret", "altaflow-config"];
const lambda = new LambdaClient({});

async function loadConfig() {
  if (cfg) return cfg;
  const p = process.env.SSM_PREFIX; // e.g. /casa-douro/listing-api
  const out = await ssm.send(new GetParametersCommand({ Names: SECRETS.map((n) => `${p}/${n}`), WithDecryption: true }));
  const get = (n) => out.Parameters.find((x) => x.Name === `${p}/${n}`)?.Value;
  let imovirtual = null;
  try {
    imovirtual = JSON.parse(get("imovirtual-credentials") || "null");
  } catch {
    console.warn("imovirtual-credentials is not valid JSON; Imovirtual runs in dry-run mode");
  }
  cfg = {
    sf: {
      loginUrl: process.env.SF_LOGIN_URL,
      clientId: get("sf-client-id"),
      username: process.env.SF_USERNAME,
      privateKey: get("sf-private-key"),
    },
    apiKey: get("api-key"),
    feedToken: get("feed-token"),
    imovirtual,
    olxWebhookSecret: get("olx-webhook-secret") || imovirtual?.webhookSecret || null,
    imovirtualToken: (() => {
      try {
        return JSON.parse(get("imovirtual-token") || "null");
      } catch {
        return null;
      }
    })(),
    photoSecret: get("photo-upload-secret") || null,
    altaflow: (() => {
      try {
        return JSON.parse(get("altaflow-config") || "null");
      } catch {
        console.warn("altaflow-config is not valid JSON; mediation contracts are off");
        return null;
      }
    })(),
    siteUrl: process.env.SITE_URL || null,
    agency: {
      name: process.env.AGENCY_NAME,
      ami: process.env.AGENCY_AMI,
      email: process.env.AGENCY_EMAIL,
      phone: process.env.AGENCY_PHONE,
    },
  };
  return cfg;
}

const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const html = (status, title, text) => ({
  statusCode: status,
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#2A2522"><h1 style="color:#7A2E2E">${esc(title)}</h1><p>${esc(text)}</p></body>`,
});
const json = (status, body) => ({ statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const same = (a, b) => !!a && !!b && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const portalFromSlug = (s) => PORTALS.find((p) => slug(p) === decodeURIComponent(s).toUpperCase().replace(/\s+/g, "-"));

export async function handler(event) {
  // Scheduled sync
  if (event.source === "casa-douro.schedule") {
    const c = await loadConfig();
    const sf = salesforce(c.sf);
    const summary = await runSync(sf, c);
    console.log(JSON.stringify({ sync: summary }));
    // Mediation contracts ride the same schedule; a failure here must not hide the sync result
    try {
      const contracts = await runContracts(sf, c);
      console.log(JSON.stringify({ contracts }));
      summary.contracts = contracts;
    } catch (e) {
      console.error(`contracts: ${e.message}`);
    }
    return summary;
  }

  // OLX notification, handed over by POST /webhooks/olx
  if (event.source === "casa-douro.olx-event") {
    const c = await loadConfig();
    const r = await applyOlxEvent(salesforce(c.sf), event.detail);
    const d = event.detail?.data?.data || event.detail?.data || {};
    console.log(JSON.stringify({ olxEvent: event.detail?.event_type, objectId: event.detail?.object_id, code: d.code ?? null, url: d.url ?? null, error: d.validation || d.detail || null, result: r }));
    return r;
  }

  const method = event.requestContext?.http?.method || "GET";
  const path = (event.rawPath || "/").replace(/\/+$/, "") || "/";
  const qs = event.queryStringParameters || {};
  const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  let body = {};
  if (event.body) {
    try {
      body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body);
    } catch {
      return json(400, { error: "Body must be JSON" });
    }
  }

  try {
    if (path === "/health") return json(200, { ok: true });
    if (method === "HEAD") return { statusCode: 200 }; // URL checks by portals

    const c = await loadConfig();
    const sf = salesforce(c.sf);
    const apiKeyOk = same(headers["x-api-key"], c.apiKey);
    const feedOk = same(qs.token, c.feedToken);

    // --- XML feed pulled by portals
    let m = path.match(/^\/feed\/([^/]+)\.xml$/);
    if (method === "GET" && m) {
      if (!feedOk) return json(401, { error: "Invalid token" });
      const portal = portalFromSlug(m[1]);
      if (!portal) return json(404, { error: "Unknown portal" });
      const listings = (await readyListings(sf, portal)).filter((l) => !l.missing);
      return { statusCode: 200, headers: { "Content-Type": "application/xml; charset=utf-8" }, body: toXmlFeed(listings, c.agency) };
    }

    // --- public data for the agency website (public fields only, see public.mjs)
    if (method === "GET" && path === "/public/listings") {
      const rows = await Promise.all((await sf.query(PUBLIC_LISTING_SOQL)).map(toPublicListing)
        .map(async (l) => withPublicPhotos(l, await readIndex(l.reference), c.siteUrl)));
      return { statusCode: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }, body: JSON.stringify(rows) };
    }
    if (method === "GET" && path === "/public/services") {
      const rows = (await sf.query(PUBLIC_SERVICE_SOQL)).map(toPublicService);
      return { statusCode: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }, body: JSON.stringify(rows) };
    }

    // --- "Meet me" button (public, like a web form)
    const apiBase = `https://${event.requestContext?.domainName}`;
    if (method === "GET" && path === "/meet") {
      return { statusCode: 200, headers: { "Content-Type": "text/html; charset=utf-8" }, body: await meetPage(sf, qs.listing, c.agency, apiBase) };
    }
    if (method === "GET" && path === "/meet/button.js") {
      return { statusCode: 200, headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "max-age=3600" }, body: buttonScript(apiBase) };
    }
    if (method === "POST" && path === "/meet") {
      const r = await bookMeeting(sf, body, c.agency);
      return json(r.status, r.body);
    }

    // --- OLX (Imovirtual): webhook must answer 2xx within 2 s, so it's queued to an async run
    if (method === "POST" && path === "/webhooks/olx") {
      body = olxUnwrap(body);
      // OLX's "Test Callback" may send a bare ping: acknowledge anything without an advert in it
      if (!body.object_id || !body.transaction_id) return json(200, { ok: true });
      if (!olxSignatureValid(c.olxWebhookSecret, body, headers["x-signature"])) return json(401, { error: "Invalid signature" });
      await lambda.send(new InvokeCommand({
        FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME,
        InvocationType: "Event",
        Payload: Buffer.from(JSON.stringify({ source: "casa-douro.olx-event", detail: body })),
      }));
      return json(200, { received: body.transaction_id });
    }

    // --- OLX (Imovirtual): connect the agency account
    if (method === "GET" && path === "/oauth/imovirtual/start") {
      if (!feedOk) return json(401, { error: "Invalid token" });
      if (!olxConfigured(c.imovirtual)) return json(400, { error: "Save imovirtual-credentials (clientId, clientSecret, apiKey) first" });
      return { statusCode: 302, headers: { Location: olxAuthorizeUrl(c.imovirtual, olxState(c.feedToken)), "Cache-Control": "no-store" } };
    }
    if (method === "GET" && path === "/oauth/imovirtual/callback") {
      if (!qs.code && !qs.state && !qs.error) return html(200, "Casa Douro · Imovirtual", "Endereço de retorno da ligação à Imovirtual. Pronto.");
      if (!olxStateValid(c.feedToken, qs.state)) return html(400, "Ligação inválida ou expirada", "Volte a iniciar a ligação à Imovirtual.");
      if (!qs.code) return html(400, "Sem código de autorização", qs.error_description || qs.error || "A Imovirtual não enviou um código.");
      if (!olxConfigured(c.imovirtual)) return html(400, "Credenciais em falta", "Guarde primeiro imovirtual-credentials.");
      const t = await olxExchangeCode(c.imovirtual, qs.code);
      c.imovirtualToken = t;
      return html(200, "Imovirtual ligada", `Conta ligada. Permissões: ${t.scope || "n/d"}. Pode fechar esta página.`);
    }

    // --- owner photo upload (signed link from POST /photos/link)
    if (path === "/photos/session" || path === "/photos/upload-url") {
      const r = await photosOwner(sf, c, method, path, qs, body);
      return { ...json(r.status, r.body), headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } };
    }

    // --- altaFlow: a mediation contract was signed. The payload is only a hint: completeContract
    // reads the flow back from the altaFlow API before anything is written.
    if (method === "POST" && path === "/webhooks/altaflow") {
      if (!altaflowConfigured(c.altaflow) || !same(qs.token, c.altaflow.webhookToken)) return json(401, { error: "Invalid token" });
      const flowId = body.flow_id || body.data?.flow_id;
      if (!flowId) return json(200, { ok: true }); // test ping
      const r = await completeContract(sf, altaflow(c.altaflow), c.altaflow, String(flowId));
      console.log(JSON.stringify({ altaflowWebhook: r }));
      return json(200, r);
    }

    // --- portal webhooks (leads, ad status)
    m = path.match(/^\/webhooks\/([^/]+)$/);
    if (method === "POST" && m) {
      if (!feedOk) return json(401, { error: "Invalid token" });
      const portal = portalFromSlug(m[1]);
      if (!portal) return json(404, { error: "Unknown portal" });
      return json(200, await handleWebhook(sf, portal, body));
    }

    if (!apiKeyOk) return json(401, { error: "Missing or invalid x-api-key" });

    if (method === "GET" && path === "/listings") return json(200, await readyListings(sf, qs.portal));

    m = path.match(/^\/listings\/([^/]+)$/);
    if (method === "GET" && m) {
      const l = await listingById(sf, decodeURIComponent(m[1]));
      return l ? json(200, l) : json(404, { error: "Not found" });
    }

    if (method === "GET" && path === "/sync/plan") {
      const jobs = await planSync(sf);
      return json(200, jobs.map((j) => ({ action: j.action, portal: j.portal, ref: j.listing?.reference || j.ref, syncStatus: j.asset?.Sync_Status__c ?? "new" })));
    }

    if (method === "POST" && (path === "/sync" || path === "/publish")) {
      if (path === "/publish" && !body.property) return json(400, { error: "Send {property: <Id or CD-ref>}" });
      if (body.property) {
        const l = await listingById(sf, body.property);
        if (!l) return json(404, { error: "Property not found" });
        if (l.missing) return json(422, { error: "Property not ready for portals", missing: l.missing });
      }
      return json(200, await runSync(sf, c, { property: body.property }));
    }

    if (method === "POST" && path === "/leads") return json(201, await createLead(sf, { ...body, source: body.source || "Website" }));

    if (path.startsWith("/photos/")) {
      const r = await photosAdmin(sf, c, method, path, qs, body);
      if (r) return json(r.status, r.body);
    }

    if (path.startsWith("/olx/")) {
      const r = await olxAdmin(sf, c, method, path, qs);
      if (r) return json(r.status, r.body);
    }

    return json(404, { error: "Route not found" });
  } catch (err) {
    console.error(err);
    return json(500, { error: err.message });
  }
}

// Webhook body (normalised): { type: "lead" | "status", listingRef, ... }
// Map each portal's real payload to this shape once you have their spec.
async function handleWebhook(sf, portal, e) {
  const ext = e.portalListingId || (e.listingRef ? portalListingId(portal, e.listingRef) : null);
  if (e.type === "status" && ext) {
    await sf.upsert("Asset", "Reference__c", ext, {
      ...(e.status ? { Status: e.status } : {}),
      ...(e.url ? { Listing_URL__c: e.url } : {}),
    });
    return { updated: ext };
  }
  if (e.type === "lead") return createLead(sf, { ...e, source: portal });
  return { ignored: true };
}

// OLX advert notification → portal publication (child Asset). The OLX uuid is its Serial Number.
async function applyOlxEvent(sf, e) {
  if (!e?.object_id) return { ignored: "no object_id" };
  const a = (await sf.query(`SELECT Id FROM Asset WHERE Portal__c = 'Imovirtual' AND SerialNumber = ${soqlString(e.object_id)} LIMIT 1`))[0];
  if (!a) return { ignored: "no matching Imovirtual publication" };
  await sf.update("Asset", a.Id, olxEventToAsset(e));
  return { updated: a.Id };
}

async function createLead(sf, l) {
  if (!l.lastName || !(l.email || l.phone)) return { error: "lastName and email or phone are required" };
  let propertyId = null;
  if (l.listingRef) {
    propertyId = (await sf.query(`SELECT Id FROM Asset WHERE ParentId = null AND Reference__c = ${soqlString(l.listingRef)} LIMIT 1`))[0]?.Id ?? null;
  }
  const res = await sf.create("Lead", {
    FirstName: l.firstName,
    LastName: l.lastName,
    Company: l.company || `${l.firstName || ""} ${l.lastName}`.trim(),
    Email: l.email,
    Phone: l.phone,
    LeadSource: l.source,
    Description: l.message,
    Interest_Type__c: l.interest,
    Budget__c: l.budget,
    Property_of_Interest__c: propertyId,
  });
  return { leadId: res.id, propertyId };
}
