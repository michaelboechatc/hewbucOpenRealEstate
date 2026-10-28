// OLX Group Real Estate Partner API (Imovirtual): OAuth, tokens, adverts, webhooks.
// Docs: https://developer.olxgroup.com/docs (authorization flow, webhooks, publish advert).
//
// Secrets (SSM, under SSM_PREFIX):
//   imovirtual-credentials  {"clientId","clientSecret","apiKey", optional "webhookSecret","authUrl","testMode","autoSync"}
//     autoSync: true lets the scheduled sync post / update / deactivate Imovirtual ads on its own.
//     Off by default: ads only change through the /olx/adverts endpoints (OLX test account rules).
//   imovirtual-token        written by the Lambda after "Connect": {access_token, refresh_token, expires_at}
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SSMClient, PutParameterCommand } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});
export const OLX_API = "https://api.olxgroup.com";
export const OLX_TOKEN_URL = `${OLX_API}/oauth/v1/token`;
export const OLX_SITE_URN = "urn:site:imovirtualcom"; // from GET /taxonomy/v1/categories/partner/<site>
const DEFAULT_AUTH_URL = "https://www.imovirtual.com/pt/crm/authorization/";
const USER_AGENT = "CasaDouroListingAPI";

export const olxConfigured = (c) => !!(c && c.clientId && c.clientSecret && c.apiKey);
export const olxConnected = (c, token) => olxConfigured(c) && !!token?.refresh_token;

// ---------- OAuth: connect an Imovirtual agency account ----------

// state = "<timestamp>.<hmac>" so the callback can check it came from us, without storing anything
export function olxState(secret) {
  const ts = Date.now().toString(36) + "." + randomBytes(6).toString("hex");
  return `${ts}.${createHmac("sha256", secret).update(ts).digest("hex").slice(0, 32)}`;
}

export function olxStateValid(secret, state) {
  const parts = String(state || "").split(".");
  if (parts.length !== 3) return false;
  const ts = `${parts[0]}.${parts[1]}`;
  const want = createHmac("sha256", secret).update(ts).digest("hex").slice(0, 32);
  const fresh = Date.now() - parseInt(parts[0], 36) < 15 * 60_000;
  return fresh && want.length === parts[2].length && timingSafeEqual(Buffer.from(want), Buffer.from(parts[2]));
}

export function olxAuthorizeUrl(c, state) {
  const u = new URL(c.authUrl || DEFAULT_AUTH_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", c.clientId);
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(c, body) {
  const res = await fetch(OLX_TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Basic " + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64"),
      "X-API-KEY": c.apiKey,
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error(`OLX token ${body.grant_type} failed (${res.status}): ${out.message || JSON.stringify(out).slice(0, 200)}`);
  return { access_token: out.access_token, refresh_token: out.refresh_token, scope: out.scope, expires_at: Date.now() + (out.expires_in || 3600) * 1000 };
}

async function saveToken(token) {
  await ssm.send(new PutParameterCommand({
    Name: `${process.env.SSM_PREFIX}/imovirtual-token`,
    Type: "SecureString",
    Overwrite: true,
    Value: JSON.stringify(token),
  }));
}

// The code is valid for 60 seconds, so this runs straight from the callback
export async function olxExchangeCode(c, code) {
  const token = await tokenRequest(c, { grant_type: "authorization_code", code });
  await saveToken(token);
  return token;
}

// Each refresh returns a NEW refresh token, so it's saved every time
export async function olxAccessToken(cfg) {
  const t = cfg.imovirtualToken;
  if (t?.access_token && t.expires_at > Date.now() + 60_000) return t.access_token;
  if (!t?.refresh_token) throw new Error("Imovirtual not connected: open /oauth/imovirtual/start");
  const fresh = await tokenRequest(cfg.imovirtual, { grant_type: "refresh_token", refresh_token: t.refresh_token });
  await saveToken(fresh);
  cfg.imovirtualToken = fresh;
  return fresh.access_token;
}

// ---------- Adverts ----------

// Every advert operation OLX offers. Results of POST / PUT / activate / deactivate / delete
// arrive later by webhook; the API answers at once with a transaction id.
export const olxAdverts = {
  create: (cfg, payload) => olxRequest(cfg, "POST", "/advert/v1", payload),
  update: (cfg, uuid, payload) => olxRequest(cfg, "PUT", `/advert/v1/${uuid}`, payload),
  get: (cfg, uuid) => olxRequest(cfg, "GET", `/advert/v1/${uuid}/meta`),
  list: (cfg, page = 1, limit = 50) => olxRequest(cfg, "GET", `/advert/v1/meta?page=${page}&limit=${limit}`),
  activate: (cfg, uuid) => olxRequest(cfg, "POST", `/advert/v1/${uuid}/activate`),
  deactivate: (cfg, uuid) => olxRequest(cfg, "POST", `/advert/v1/${uuid}/deactivate`),
  remove: (cfg, uuid) => olxRequest(cfg, "DELETE", `/advert/v1/${uuid}`),
};

// Some OLX notifications wrap the whole event in "data" (see the advert lifecycle examples)
export function olxUnwrap(e) {
  return e && !e.object_id && e.data?.object_id ? e.data : e;
}

export async function olxRequest(cfg, method, path, body) {
  const token = await olxAccessToken(cfg);
  const res = await fetch(`${OLX_API}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "X-API-KEY": cfg.imovirtual.apiKey,
      "User-Agent": USER_AGENT,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const out = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = out.errors ? out.errors.map((e) => `${e.field}: ${e.message}`).join("; ") : out.message || JSON.stringify(out).slice(0, 200);
    throw new Error(`OLX ${method} ${path} failed (${res.status}): ${detail}`);
  }
  return out;
}

// ---------- Webhooks ----------

// x-signature = hex HMAC-SHA1 of "<object_id>,<transaction_id>" keyed with the notification secret
export function olxSignatureValid(secret, e, signature) {
  if (!secret || !signature || !e?.object_id || !e?.transaction_id) return false;
  const want = createHmac("sha1", secret).update(`${e.object_id},${e.transaction_id}`).digest("hex");
  const got = String(signature).toLowerCase();
  return want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got));
}

// OLX advert code → Portal Status picklist
const CODE_TO_STATUS = {
  active: "Published",
  new: "Draft",
  moderated: "Rejected",
  removed_by_moderator: "Rejected",
  blocked: "Rejected",
  outdated: "Paused",
  unpaid: "Paused",
  removed_by_user: "Removed",
};

// Turns an OLX notification into the fields to write on the Portal Publication (Asset)
export function olxEventToAsset(e) {
  const d = e.data?.data && !e.data.code ? e.data.data : e.data || {};
  const now = new Date().toISOString();
  if (/_error$/.test(e.event_type || "")) {
    const why = [d.title, d.detail, ...(d.validation || []).map((v) => `${v.field}: ${v.detail}`)].filter(Boolean).join(" · ");
    return { Sync_Status__c: "Error", Sync_Error__c: `${e.event_type}: ${why}`.slice(0, 255), Last_Sync__c: now };
  }
  const fields = { Last_Sync__c: now };
  if (e.event_type === "advert_deleted_success") fields.Portal_Status__c = "Removed";
  else if (e.event_type === "advert_deactivated_success") fields.Portal_Status__c = "Paused";
  else if (e.event_type === "advert_activated_success") fields.Portal_Status__c = "Published";
  else if (d.code && CODE_TO_STATUS[d.code]) fields.Portal_Status__c = CODE_TO_STATUS[d.code];
  if (d.url) fields.Listing_URL__c = d.url;
  if (fields.Portal_Status__c === "Published" && d.activated_at !== undefined) fields.Published_On__c = now.slice(0, 10);
  if (d.moderation?.reason) fields.Sync_Error__c = `Moderation: ${d.moderation.reason} ${d.moderation.description || ""}`.trim().slice(0, 255);
  else if (fields.Portal_Status__c) fields.Sync_Error__c = null;
  return fields;
}
