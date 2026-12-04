// Minimal altaFlow (airSlate) API client: JWT bearer login, create a pre-filled flow, read a flow,
// download its signed PDF. No dependencies: Node's crypto signs the JWT, global fetch does HTTP.
//
// Calls known to work against the live API:
//   - token: POST https://oauth.airslate.com/public/oauth/token, JWT grant, RS256,
//            claims aud = app client id, sub = altaFlow user UUID (required), iss = oauth.airslate.com
//   - POST /organizations/{org}/templates/{template}/flows  {documents: [{id, fields: [{name, value}]}]}
//            → {id, share_links: [{url}], …}. The template needs the "Pre-fill via API" bot.
//   - rate limit: 150 requests/minute per account, shared by every app on it.
//
// Not yet verified, check in a test workspace (see docs/e-signature.md, "To confirm"):
//   - getFlow: path and the field/values that say the flow is completed (flowCompleted below)
//   - downloadSignedPdf: the endpoint for a completed flow's documents
// Both are isolated here so only this file changes once they are known.
import { createSign } from "node:crypto";

const API = "https://api.airslate.io/v1";
const TOKEN_URL = "https://oauth.airslate.com/public/oauth/token";
let session = null; // { token, expiresAt }, reused while the Lambda container stays warm

const b64url = (input) => Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

// Config (SSM parameter altaflow-config, JSON):
//   { orgId, templateId, documentId, clientId, userId, privateKey, webhookToken }
export const altaflowConfigured = (c) =>
  !!(c && c.orgId && c.templateId && c.documentId && c.clientId && c.userId && c.privateKey);

export function signAssertion({ clientId, userId, privateKey }, now = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    aud: clientId, sub: userId, iss: "oauth.airslate.com", iat: now, exp: now + 600, scope: "openid email profile",
  }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(privateKey))}`;
}

async function login(c, fetchFn) {
  const res = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signAssertion(c) }),
  });
  // Never log the body: some error paths carry token material
  if (!res.ok) throw new Error(`altaFlow login failed: HTTP ${res.status}`);
  const body = await res.json();
  if (!body.access_token) throw new Error("altaFlow login returned no access_token");
  const ttl = Number(body.expires_in) || 2 * 24 * 3600; // tokens last two days
  return { token: body.access_token, expiresAt: Date.now() + Math.max(ttl - 3600, 60) * 1000 };
}

export function altaflow(c, { fetchFn = fetch } = {}) {
  const base = `/organizations/${c.orgId}/templates/${c.templateId}`;

  async function call(method, path, { body, raw = false, retry = true } = {}) {
    if (!session || session.expiresAt <= Date.now()) session = await login(c, fetchFn);
    const res = await fetchFn(`${API}${path}`, {
      method,
      headers: { Accept: raw ? "*/*" : "application/json", "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) {
      session = null; // token revoked or expired early: log in again once
      return call(method, path, { body, raw, retry: false });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`altaFlow ${method} ${path} failed: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    if (raw) return Buffer.from(await res.arrayBuffer());
    return res.status === 204 ? null : res.json();
  }

  return {
    // Start a flow from the mediation contract template, pre-filled. Returns {flowId, signingLink}.
    async createFlow(fields) {
      const out = await call("POST", `${base}/flows`, {
        body: { documents: [{ id: c.documentId, fields: Object.entries(fields).map(([name, value]) => ({ name, value: String(value ?? "") })) }] },
      });
      return { flowId: out.id, signingLink: (out.share_links || []).map((l) => l.url).find(Boolean) || null, raw: out };
    },

    // Not yet verified against a live workspace: path and shape. Assumed GET on the flow under its template.
    getFlow: (flowId) => call("GET", `${base}/flows/${encodeURIComponent(flowId)}`),

    // Not yet verified against a live workspace: endpoint. Assumed: list the flow's documents, then download each as PDF.
    // Returns [{name, pdf: Buffer}].
    async downloadSignedPdf(flowId) {
      const docs = await call("GET", `${base}/flows/${encodeURIComponent(flowId)}/documents`);
      const list = Array.isArray(docs) ? docs : docs?.data || [];
      if (!list.length) throw new Error(`altaFlow flow ${flowId} has no documents to download`);
      const out = [];
      for (const d of list) {
        const pdf = await call("GET", `${base}/flows/${encodeURIComponent(flowId)}/documents/${encodeURIComponent(d.id)}/download`, { raw: true });
        if (pdf.subarray(0, 4).toString() !== "%PDF") throw new Error(`altaFlow document ${d.id} did not download as a PDF`);
        out.push({ name: d.name || d.id, pdf });
      }
      return out;
    },
  };
}

// Not yet verified: which field says a flow is finished. Accepts the likely spellings so the first live run
// shows which one is real (log the flow once and narrow this down).
export function flowCompleted(flow) {
  const s = String(flow?.status || flow?.state || "").toUpperCase();
  return s === "COMPLETED" || s === "COMPLETE" || s === "FINISHED" || !!flow?.completed_at;
}

// Not yet verified: which field holds the template id on a flow
export const flowTemplateId = (flow) => flow?.template_id || flow?.template?.id || null;

export const resetAltaflowSession = () => { session = null; };
