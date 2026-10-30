// Publishing to portals.
//
// Imovirtual: official OLX Group Real Estate Partner API (https://developer.olxgroup.com/docs).
//   Needs the "imovirtual-credentials" secret and a connected account (/oauth/imovirtual/start).
//   Until then every call runs in "dry-run" mode: nothing is sent, the payload is returned
//   and the ad stays Draft. Attribute and category URNs must match the OLX taxonomy.
//
// Idealista / Casa SAPO / SUPERCASA / Website: no publishing API. They read the XML feed
//   (GET /feed/{portal}.xml), so publish / update / remove only update Salesforce.

import { olxConnected, olxAdverts, OLX_SITE_URN } from "./olx.mjs";

const FEED_PORTALS = ["Idealista", "Casa SAPO", "SUPERCASA", "Website"];

export const slug = (portal) => portal.toUpperCase().replace(/\s+/g, "-");
export const portalListingId = (portal, ref) => `${slug(portal)}-${ref}`;

// action: "publish" | "update" | "remove"
export async function sendToPortal(action, portal, listing, existing, cfg) {
  if (FEED_PORTALS.includes(portal)) {
    return { mode: "feed", status: action === "remove" ? "Removed" : "Published", url: existing?.url ?? null };
  }
  if (portal === "Imovirtual") return imovirtual(action, listing, existing, cfg);
  throw new Error(`Unknown portal: ${portal}`);
}

// ---------- Imovirtual (OLX) ----------
// Auth, tokens and webhooks live in olx.mjs. Adverts are processed asynchronously by OLX:
// the API answers "TO_POST" and the URL / final status arrive later by webhook.

// OLX test-account rules (https://developer.olxgroup.com/docs/test-account): title starts with
// [qatest-mercury], fixed description, at most 5 active adverts. On unless credentials say "testMode": false.
export const OLX_TEST_TITLE = "[qatest-mercury]";
export const OLX_TEST_DESCRIPTION =
  "Este anúncio é um teste e será removido em breve. Lamentamos caso o tenha encontrado na sua pesquisa e obrigado pela sua compreensão!";
export const OLX_TEST_MAX_ACTIVE = 5;
export const olxTestMode = (c) => !c || c.testMode !== false;

// Approximate zone centres (exact: false), since the demo stores no coordinates
const ZONE_COORDS = {
  "Porto Centro": [41.1496, -8.6109],
  Boavista: [41.1579, -8.6291],
  "Foz do Douro": [41.1527, -8.6744],
  Matosinhos: [41.1844, -8.6963],
  Maia: [41.2357, -8.6199],
  "Vila Nova de Gaia": [41.1239, -8.6118],
};

// Category and attribute URNs come from the live Imovirtual taxonomy:
//   GET https://api.olxgroup.com/taxonomy/v1/categories/partner/urn:site:imovirtualcom  (X-API-KEY only)
// Mandatory: number-of-rooms (apartments), net-area-m2, energy-certificate (not land), market (for sale).
const OLX_KIND = { Apartment: "apartments", House: "houses", Commercial: "stores", Land: "lots", Garage: "garages" };
export const olxCategory = (l) => `urn:concept:${OLX_KIND[l.propertyType] || "apartments"}-for-${l.operation === "rent" ? "rent" : "sale"}`;
const OLX_ENERGY = { "A+": "a-plus", A: "a", B: "b", "B-": "b-minus", C: "c", D: "d", E: "e", F: "f", G: "g", Exempt: "exempt" };
const concept = (v) => `urn:concept:${v}`;

function olxFloor(floor) {
  const f = String(floor ?? "").trim().toLowerCase();
  if (!f) return null;
  if (/^(0|r\/?c|rc|ground)/.test(f)) return "ground-floor";
  const n = parseInt(f, 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return n > 10 ? "floor-higher-10" : `floor-${n}`;
}

// Test images on the agency website, used while a property has no approved photos (see photos.mjs)
export const olxTestImages = (siteUrl) =>
  siteUrl ? [1, 2].map((i) => ({ url: `${siteUrl.replace(/\/$/, "")}/media/olx-test-${i}.jpg` })) : [];

export function imovirtualPayload(l, agency, test, siteUrl) {
  const [lat, lon] = ZONE_COORDS[l.zone] || ZONE_COORDS["Porto Centro"];
  const category = olxCategory(l);
  const kind = OLX_KIND[l.propertyType] || "apartments";
  const rooms = l.bedrooms != null ? Math.max(1, l.bedrooms) : null; // T0 studio counts as 1 room
  const bathrooms = l.bathrooms != null ? (l.bathrooms >= 4 ? "4-or-more" : String(Math.max(1, Math.round(l.bathrooms)))) : null;
  const floor = kind === "apartments" ? olxFloor(l.floor) : null;
  const attr = (urn, value) => (value == null || value === "" ? [] : [{ urn: concept(urn), value: String(value) }]);
  return {
    site_urn: OLX_SITE_URN,
    category_urn: category,
    title: test ? `${OLX_TEST_TITLE} ${l.title}`.slice(0, 70) : l.title.slice(0, 70),
    description: test ? OLX_TEST_DESCRIPTION : l.description.pt,
    price: { value: Number(l.price) || 0, currency: "EUR" },
    location: { lat, lon, exact: false },
    // Approved property photos (cover first, OLX takes the first as main image); test images until there are some
    images: l.photos?.length ? l.photos.slice(0, 30).map((url) => ({ url })) : olxTestImages(siteUrl),
    attributes: [
      ...(rooms != null && ["apartments", "houses"].includes(kind) ? attr("number-of-rooms", rooms > 10 ? concept("more") : concept(rooms)) : []),
      ...attr("net-area-m2", l.netArea),
      ...(kind !== "lots" && l.energyRating ? attr("energy-certificate", concept(OLX_ENERGY[l.energyRating] || "exempt")) : []),
      ...(l.operation !== "rent" && kind !== "lots" ? attr("market", concept("secondary")) : []),
      ...(bathrooms && ["apartments", "houses"].includes(kind) ? attr("number-of-bathrooms", concept(bathrooms)) : []),
      ...(floor ? attr("floor-no", concept(floor)) : []),
    ],
    contact: { name: agency.name, email: agency.email, phone: String(agency.phone || "").replace(/\D/g, "").slice(-9) },
    custom_fields: { id: l.reference, reference_id: l.reference },
  };
}

async function imovirtual(action, listing, existing, cfg) {
  const c = cfg.imovirtual;
  const payload = action === "remove" ? null : imovirtualPayload(listing, cfg.agency, olxTestMode(c), cfg.siteUrl);
  if (!olxConnected(c, cfg.imovirtualToken)) {
    return { mode: "dry-run", status: action === "remove" ? "Removed" : "Draft", url: existing?.url ?? null, payload };
  }

  const remoteId = existing?.remoteId; // OLX advert uuid, kept after the first publish
  let body;
  if (action === "remove") {
    if (remoteId) body = await olxAdverts.deactivate(cfg, remoteId); // test rules: deactivate, then delete by hand
  } else if (remoteId) {
    body = await olxAdverts.update(cfg, remoteId, payload);
  } else {
    body = await olxAdverts.create(cfg, payload);
  }
  return {
    mode: olxTestMode(c) ? "live-test" : "live",
    status: action === "remove" ? "Removed" : "Draft", // "Published" + URL come by webhook
    url: existing?.url || null,
    remoteId: body?.data?.uuid || remoteId || null,
    response: body,
  };
}
