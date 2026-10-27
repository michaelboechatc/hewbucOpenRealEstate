// Publishing to portals.
//
// Imovirtual: official OLX Group Real Estate Partner API (https://developer.olxgroup.com/docs).
//   Credentials come from the SSM secret "imovirtual-credentials" (JSON, see README).
//   Without credentials every call runs in "dry-run" mode: nothing is sent, the payload
//   is returned and the ad stays Draft. The payload shape and endpoints are a starting
//   point. Align them with the OLX docs and taxonomy during partner onboarding.
//
// Idealista / Casa SAPO / SUPERCASA / Website: no publishing API. They read the XML feed
//   (GET /feed/{portal}.xml), so publish / update / remove only update Salesforce.

const FEED_PORTALS = ["Idealista", "Casa SAPO", "SUPERCASA", "Website"];

export const slug = (portal) => portal.toUpperCase().replace(/\s+/g, "-");
export const portalListingId = (portal, ref) => `${slug(portal)}-${ref}`;

// action: "publish" | "update" | "remove"
export async function sendToPortal(action, portal, listing, existing, cfg) {
  if (FEED_PORTALS.includes(portal)) {
    return { mode: "feed", status: action === "remove" ? "Removed" : "Published", url: existing?.url ?? null };
  }
  if (portal === "Imovirtual") return imovirtual(action, listing, existing, cfg.imovirtual, cfg.agency);
  throw new Error(`Unknown portal: ${portal}`);
}

// ---------- Imovirtual (OLX) ----------
let olxToken = null; // { value, expiresAt }

async function olxAccessToken(c) {
  if (olxToken && olxToken.expiresAt > Date.now() + 60_000) return olxToken.value;
  const res = await fetch(c.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(
      c.refreshToken
        ? { grant_type: "refresh_token", refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret }
        : { grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret }
    ),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Imovirtual auth failed (${res.status}): ${JSON.stringify(body)}`);
  olxToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000 };
  return olxToken.value;
}

function imovirtualPayload(l, agency) {
  return {
    custom_fields: { id: l.reference, reference_id: l.reference },
    title: l.title,
    description: l.description.pt,
    category_urn: null, // from the OLX taxonomy, e.g. apartments for sale / rent
    price: { value: l.price, currency: "EUR" },
    location: { postal_code: l.postalCode, exact: false },
    attributes: [
      { urn: "rooms_num", value: l.bedrooms },
      { urn: "m", value: l.grossArea },
      { urn: "energy_certificate", value: l.energyRating },
    ],
    contact: { name: agency.name, email: agency.email, phone: agency.phone },
  };
}

async function imovirtual(action, listing, existing, c, agency) {
  const payload = action === "remove" ? null : imovirtualPayload(listing, agency);
  const configured = c && c.apiUrl && c.tokenUrl && c.clientId && c.clientSecret;
  if (!configured) {
    return { mode: "dry-run", status: action === "remove" ? "Removed" : "Draft", url: existing?.url ?? null, payload };
  }

  const token = await olxAccessToken(c);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(c.apiKey ? { "X-API-KEY": c.apiKey } : {}) };
  const remoteId = existing?.remoteId; // OLX advert id, kept after the first publish
  let res;
  if (action === "publish" || !remoteId) {
    res = await fetch(`${c.apiUrl}/adverts`, { method: "POST", headers, body: JSON.stringify(payload) });
  } else if (action === "update") {
    res = await fetch(`${c.apiUrl}/adverts/${remoteId}`, { method: "PUT", headers, body: JSON.stringify(payload) });
  } else {
    res = await fetch(`${c.apiUrl}/adverts/${remoteId}`, { method: "DELETE", headers });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Imovirtual ${action} failed (${res.status}): ${JSON.stringify(body).slice(0, 200)}`);
  // Ads are moderated, so the public URL usually arrives later via webhook
  return {
    mode: "live",
    status: action === "remove" ? "Removed" : "Draft",
    url: body.url || existing?.url || null,
    remoteId: body.uuid || body.id || remoteId || null,
    response: body,
  };
}
