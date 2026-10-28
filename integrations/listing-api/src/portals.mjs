// Publishing to portals.
//
// Imovirtual: official OLX Group Real Estate Partner API (https://developer.olxgroup.com/docs).
//   Needs the "imovirtual-credentials" secret and a connected account (/oauth/imovirtual/start).
//   Until then every call runs in "dry-run" mode: nothing is sent, the payload is returned
//   and the ad stays Draft. Attribute and category URNs must match the OLX taxonomy.
//
// Idealista / Casa SAPO / SUPERCASA / Website: no publishing API. They read the XML feed
//   (GET /feed/{portal}.xml), so publish / update / remove only update Salesforce.

import { olxConnected, olxRequest, OLX_SITE_URN } from "./olx.mjs";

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

// Category URNs follow the OLX taxonomy; confirm them for Imovirtual during onboarding
function olxCategory(l) {
  const kind = { Apartment: "apartments", House: "houses", Commercial: "commercial-properties", Land: "terrains" }[l.propertyType] || "apartments";
  return `urn:concept:${kind}-for-${l.operation === "rent" ? "rent" : "sale"}`;
}

export function imovirtualPayload(l, agency, test) {
  const [lat, lon] = ZONE_COORDS[l.zone] || ZONE_COORDS["Porto Centro"];
  return {
    site_urn: OLX_SITE_URN,
    category_urn: olxCategory(l),
    title: test ? `${OLX_TEST_TITLE} ${l.title}`.slice(0, 70) : l.title,
    description: test ? OLX_TEST_DESCRIPTION : l.description.pt,
    custom_fields: { id: l.reference, reference_id: l.reference },
    location: { lat, lon, exact: false },
    images: [],
    attributes: [
      { urn: "urn:concept:price", value: String(l.price ?? "") },
      { urn: "urn:concept:currency", value: "urn:concept:eur" },
      ...(l.bedrooms != null ? [{ urn: "urn:concept:number-of-rooms", value: `urn:concept:${l.bedrooms}` }] : []),
      ...(l.grossArea != null ? [{ urn: "urn:concept:gross-area-m2", value: String(l.grossArea) }] : []),
      ...(l.netArea != null ? [{ urn: "urn:concept:net-area-m2", value: String(l.netArea) }] : []),
      ...(l.energyRating ? [{ urn: "urn:concept:energy-certificate", value: l.energyRating }] : []),
    ],
    contact: { name: agency.name, email: agency.email, phone: agency.phone },
  };
}

async function imovirtual(action, listing, existing, cfg) {
  const c = cfg.imovirtual;
  const payload = action === "remove" ? null : imovirtualPayload(listing, cfg.agency, olxTestMode(c));
  if (!olxConnected(c, cfg.imovirtualToken)) {
    return { mode: "dry-run", status: action === "remove" ? "Removed" : "Draft", url: existing?.url ?? null, payload };
  }

  const remoteId = existing?.remoteId; // OLX advert uuid, kept after the first publish
  let body;
  if (action === "remove") {
    if (remoteId) body = await olxRequest(cfg, "POST", `/advert/v1/${remoteId}/deactivate`); // test rules: deactivate, don't delete
  } else if (remoteId) {
    body = await olxRequest(cfg, "PUT", `/advert/v1/${remoteId}`, payload);
  } else {
    body = await olxRequest(cfg, "POST", "/advert/v1", payload);
  }
  return {
    mode: olxTestMode(c) ? "live-test" : "live",
    status: action === "remove" ? "Removed" : "Draft", // "Published" + URL come by webhook
    url: existing?.url || null,
    remoteId: body?.data?.uuid || remoteId || null,
    response: body,
  };
}
