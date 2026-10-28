// Imovirtual advert management, one endpoint per OLX operation (all need x-api-key):
//
//   GET    /olx/adverts                       list the account's adverts (OLX metadata) + matching Salesforce refs
//   GET    /olx/adverts/{ref}                 one advert: OLX metadata + the Salesforce Portal Publication
//   POST   /olx/adverts/{ref}/preview         the payload that would be sent (nothing is sent)
//   POST   /olx/adverts/{ref}/publish         POST   /advert/v1
//   POST   /olx/adverts/{ref}/update          PUT    /advert/v1/{uuid}
//   POST   /olx/adverts/{ref}/deactivate      POST   /advert/v1/{uuid}/deactivate
//   POST   /olx/adverts/{ref}/activate        POST   /advert/v1/{uuid}/activate
//   DELETE /olx/adverts/{ref}                 DELETE /advert/v1/{uuid}
//
// {ref} is the property reference (CD-2026-028) or the OLX advert uuid. OLX processes each request
// asynchronously; the outcome (status, ad URL, errors) arrives on POST /webhooks/olx and is written
// to the property's Imovirtual Portal Publication (Asset).
import { soqlString } from "./salesforce.mjs";
import { listingById } from "./listings.mjs";
import { imovirtualPayload, portalListingId, olxTestMode, OLX_TEST_MAX_ACTIVE } from "./portals.mjs";
import { olxAdverts, olxConnected } from "./olx.mjs";
import { contentHash, remoteIdFrom } from "./sync.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_FIELDS = "Id, Name, Product2Id, Product2.ProductCode, Portal_Status__c, Listing_URL__c, Sync_Status__c, Sync_Error__c, Last_Sync__c, Description";

const publication = (a) =>
  a && {
    id: a.Id,
    ref: a.Product2?.ProductCode,
    uuid: remoteIdFrom(a),
    status: a.Portal_Status__c,
    url: a.Listing_URL__c,
    syncStatus: a.Sync_Status__c,
    lastError: a.Sync_Error__c,
    lastSync: a.Last_Sync__c,
  };

async function imovirtualAssets(sf) {
  return sf.query(`SELECT ${ASSET_FIELDS} FROM Asset WHERE Portal__c = 'Imovirtual'`);
}

// Find the property's Imovirtual publication by CD-ref or OLX uuid
async function resolve(sf, ref) {
  const assets = await imovirtualAssets(sf);
  if (UUID.test(ref)) {
    const a = assets.find((x) => remoteIdFrom(x) === ref);
    return { asset: a || null, ref: a?.Product2?.ProductCode || null, uuid: ref };
  }
  const a = assets.find((x) => x.Product2?.ProductCode === ref) || null;
  return { asset: a, ref, uuid: a ? remoteIdFrom(a) : null };
}

const err = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

export async function olxAdmin(sf, cfg, method, path, qs = {}) {
  const c = cfg.imovirtual;
  const m = path.match(/^\/olx\/adverts(?:\/([^/]+))?(?:\/(preview|publish|update|activate|deactivate))?$/);
  if (!m) return null;
  const [, rawRef, action] = m;
  const ref = rawRef ? decodeURIComponent(rawRef) : null;

  // Preview works before connecting: shows exactly what would be sent
  if (method === "POST" && action === "preview") {
    const l = await listingById(sf, ref);
    if (!l) return err(404, "Property not found");
    return { status: 200, body: { request: { method: "POST", path: "/advert/v1", body: imovirtualPayload(l, cfg.agency, olxTestMode(c), cfg.siteUrl) }, missing: l.missing } };
  }

  if (!olxConnected(c, cfg.imovirtualToken)) return err(409, "Imovirtual not connected: open /oauth/imovirtual/start?token=<feed token>");

  if (method === "GET" && !ref) {
    const page = Number(qs.page) || 1;
    const response = await olxAdverts.list(cfg, page);
    const assets = await imovirtualAssets(sf);
    const byUuid = new Map(assets.map((a) => [remoteIdFrom(a), a]));
    const items = (response.data || []).map((x) => ({ ...x, salesforce: publication(byUuid.get(x.uuid || x.object_id)) || null }));
    return { status: 200, body: { request: { method: "GET", path: `/advert/v1/meta?page=${page}&limit=50` }, response: { ...response, data: items } } };
  }

  const { asset, uuid, ref: propertyRef } = await resolve(sf, ref);
  const now = new Date().toISOString();

  if (method === "GET" && !action) {
    if (!uuid) return err(404, "No Imovirtual advert for this property yet", { publication: publication(asset) });
    const response = await olxAdverts.get(cfg, uuid);
    return { status: 200, body: { request: { method: "GET", path: `/advert/v1/${uuid}/meta` }, response, publication: publication(asset) } };
  }

  if (method === "POST" && (action === "publish" || action === "update")) {
    const l = await listingById(sf, propertyRef);
    if (!l) return err(404, "Property not found");
    if (l.missing) return err(422, "Property not ready for portals", { missing: l.missing });
    const payload = imovirtualPayload(l, cfg.agency, olxTestMode(c), cfg.siteUrl);
    const live = asset && uuid && asset.Portal_Status__c !== "Removed";

    let request, response;
    if (action === "publish") {
      if (live) return err(409, `Already on Imovirtual (${uuid}): use update`, { publication: publication(asset) });
      if (olxTestMode(c)) {
        const active = (await imovirtualAssets(sf)).filter((a) => remoteIdFrom(a) && a.Portal_Status__c !== "Removed").length;
        if (active >= OLX_TEST_MAX_ACTIVE) return err(429, `OLX test account limit: ${OLX_TEST_MAX_ACTIVE} adverts. Delete one first.`);
      }
      request = { method: "POST", path: "/advert/v1", body: payload };
      response = await olxAdverts.create(cfg, payload);
    } else {
      if (!uuid) return err(404, "No Imovirtual advert for this property yet: publish first");
      request = { method: "PUT", path: `/advert/v1/${uuid}`, body: payload };
      response = await olxAdverts.update(cfg, uuid, payload);
    }

    const newUuid = response?.data?.uuid || uuid;
    const owner = asset ? null : (await sf.query(`SELECT Owner__c FROM Product2 WHERE Id = ${soqlString(l.salesforceId)}`))[0]?.Owner__c;
    await sf.upsert("Asset", "Portal_Listing_Id__c", portalListingId("Imovirtual", l.reference), {
      ...(asset ? {} : { Name: `Imovirtual · ${l.reference}`, Product2Id: l.salesforceId, AccountId: owner, Portal__c: "Imovirtual" }),
      Description: `remoteId:${newUuid}`,
      ...(action === "publish" ? { Portal_Status__c: "Draft", Listing_URL__c: null } : {}),
      Sync_Status__c: "Synced",
      Synced_Hash__c: contentHash(l),
      Sync_Error__c: null,
      Last_Sync__c: now,
    });
    return { status: 202, body: { request, response, note: "Accepted by OLX. Status and ad URL arrive by webhook." } };
  }

  if ((method === "POST" && (action === "activate" || action === "deactivate")) || (method === "DELETE" && !action)) {
    if (!uuid) return err(404, "No Imovirtual advert for this property yet");
    const op = method === "DELETE" ? "remove" : action;
    const request = { method: method === "DELETE" ? "DELETE" : "POST", path: `/advert/v1/${uuid}${op === "remove" ? "" : `/${op}`}` };
    const response = await olxAdverts[op](cfg, uuid);
    if (asset) await sf.update("Asset", asset.Id, { Last_Sync__c: now, Sync_Error__c: null });
    return { status: 202, body: { request, response, note: "Accepted by OLX. The result arrives by webhook." } };
  }

  return err(405, "Method not allowed");
}
