// Minimal Salesforce REST client: JWT bearer login + query / create / update / upsert.
// No dependencies: Node's crypto signs the JWT, global fetch does HTTP.
import { createSign } from "node:crypto";

const API = "v62.0";
let session = null; // reused while the Lambda container stays warm

function b64url(input) {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function login({ loginUrl, clientId, username, privateKey }) {
  const header = b64url(JSON.stringify({ alg: "RS256" }));
  const claims = b64url(
    JSON.stringify({ iss: clientId, sub: username, aud: loginUrl, exp: Math.floor(Date.now() / 1000) + 180 })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${b64url(signer.sign(privateKey))}`;

  const res = await fetch(`${loginUrl}/services/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Salesforce login failed: ${body.error} ${body.error_description || ""}`);
  return { instanceUrl: body.instance_url, token: body.access_token };
}

export function salesforce(config) {
  async function call(method, path, body, retry = true) {
    session ??= await login(config);
    const res = await fetch(`${session.instanceUrl}/services/data/${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) {
      session = null; // token expired: log in again once
      return call(method, path, body, false);
    }
    if (res.status === 204) return null;
    const data = await res.json();
    if (!res.ok) throw new Error(`Salesforce ${method} ${path} failed: ${JSON.stringify(data)}`);
    return data;
  }

  return {
    query: async (soql) => (await call("GET", `/query?q=${encodeURIComponent(soql)}`)).records,
    create: (sobject, record) => call("POST", `/sobjects/${sobject}`, record),
    update: (sobject, id, record) => call("PATCH", `/sobjects/${sobject}/${id}`, record),
    // Create or update by external ID in one call
    upsert: (sobject, extField, extValue, record) =>
      call("PATCH", `/sobjects/${sobject}/${extField}/${encodeURIComponent(extValue)}`, record),
  };
}

// Escape a value for use inside a SOQL string literal
export const soqlString = (v) => `'${String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
