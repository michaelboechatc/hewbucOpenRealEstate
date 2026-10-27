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
//   GET  /meet?listing=CD-…              public      "Meet me" page: visitor requests a call
//   GET  /meet/button.js                 public      embeddable "Meet me" button
//   POST /meet                           public      creates Lead + Salesforce Event, returns .ics invite
//   GET  /public/listings, /public/services  public  website data (public fields only)
//
// EventBridge invokes the handler with {"source":"casa-douro.schedule"} to run the sync.
import { timingSafeEqual } from "node:crypto";
import { SSMClient, GetParametersCommand } from "@aws-sdk/client-ssm";
import { salesforce, soqlString } from "./salesforce.mjs";
import { readyListings, listingById, toXmlFeed, PORTALS } from "./listings.mjs";
import { slug, portalListingId } from "./portals.mjs";
import { planSync, runSync } from "./sync.mjs";
import { meetPage, buttonScript, bookMeeting } from "./meet.mjs";
import { PUBLIC_LISTING_SOQL, PUBLIC_SERVICE_SOQL, toPublicListing, toPublicService } from "./public.mjs";

const ssm = new SSMClient({});
let cfg = null;

const SECRETS = ["sf-private-key", "sf-client-id", "api-key", "feed-token", "imovirtual-credentials"];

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
    agency: {
      name: process.env.AGENCY_NAME,
      ami: process.env.AGENCY_AMI,
      email: process.env.AGENCY_EMAIL,
      phone: process.env.AGENCY_PHONE,
    },
  };
  return cfg;
}

const json = (status, body) => ({ statusCode: status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const same = (a, b) => !!a && !!b && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const portalFromSlug = (s) => PORTALS.find((p) => slug(p) === decodeURIComponent(s).toUpperCase().replace(/\s+/g, "-"));

export async function handler(event) {
  // Scheduled sync
  if (event.source === "casa-douro.schedule") {
    const c = await loadConfig();
    const summary = await runSync(salesforce(c.sf), c);
    console.log(JSON.stringify({ sync: summary }));
    return summary;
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
      const rows = (await sf.query(PUBLIC_LISTING_SOQL)).map(toPublicListing);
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
    await sf.upsert("Asset", "Portal_Listing_Id__c", ext, {
      ...(e.status ? { Portal_Status__c: e.status } : {}),
      ...(e.url ? { Listing_URL__c: e.url } : {}),
      ...(e.views != null ? { Views__c: e.views } : {}),
      ...(e.status === "Published" ? { Published_On__c: new Date().toISOString().slice(0, 10) } : {}),
      Last_Sync__c: new Date().toISOString(),
    });
    return { updated: ext };
  }
  if (e.type === "lead") {
    const lead = await createLead(sf, { ...e, source: portal });
    if (ext) {
      const a = (await sf.query(`SELECT Id, Leads_Received__c FROM Asset WHERE Portal_Listing_Id__c = ${soqlString(ext)} LIMIT 1`))[0];
      if (a) await sf.update("Asset", a.Id, { Leads_Received__c: (a.Leads_Received__c || 0) + 1 });
    }
    return lead;
  }
  return { ignored: true };
}

async function createLead(sf, l) {
  if (!l.lastName || !(l.email || l.phone)) return { error: "lastName and email or phone are required" };
  let propertyId = null;
  if (l.listingRef) {
    propertyId = (await sf.query(`SELECT Id FROM Product2 WHERE ProductCode = ${soqlString(l.listingRef)} LIMIT 1`))[0]?.Id ?? null;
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
