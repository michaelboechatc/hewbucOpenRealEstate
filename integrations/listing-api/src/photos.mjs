// Property photos: owner upload link → private "incoming" area → agent approves → published on the website.
//
//   Photos bucket (private, see template.yaml):
//     incoming/<ref>/<uuid>.<ext>   owner uploads, through presigned PUT URLs. Expire after 30 days.
//     photos/<ref>/<nn>.jpg         approved photos, served by CloudFront at <site>/photos/<ref>/<nn>.jpg
//     photos/<ref>/index.json       {ref, cover, photos: [{name}], updatedAt}: order and cover
//
//   Owner (upload token, see uploadToken):
//     GET  /photos/session?ref=&t=          is the link valid? property title, limits
//     POST /photos/upload-url {ref,t,files} presigned PUT URLs, one per file
//   Agent (x-api-key):
//     POST /photos/link {ref, days}         upload link for the owner
//     GET  /photos/incoming?ref=            uploads waiting for review (presigned previews) + published photos
//     POST /photos/approve {ref, keys, cover}  publish, in this order; EXIF/GPS stripped again here
//     POST /photos/remove {ref, names, incoming}  unpublish photos / discard uploads
//
// No npm dependencies: S3 calls use the AWS SDK that ships with the Lambda runtime, presigned URLs
// are signed here (SigV4 query signing) with the function's own credentials.
import { createHmac, createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { soqlString } from "./salesforce.mjs";
import { PROPERTY_WHERE } from "./listings.mjs";
import { photoUrls } from "./photo-urls.mjs";

const s3 = new S3Client({});
const BUCKET = () => process.env.PHOTOS_BUCKET;
export const photosEnabled = () => !!BUCKET();

export const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heic", "image/webp": "webp" };
export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_FILES = 40; // per request
const MAX_INCOMING = 200; // per property, waiting for review
const MAX_PUBLISHED = 60;
const PUT_EXPIRES = 15 * 60;
const PREVIEW_EXPIRES = 60 * 60;
// Onboarding checklist item ticked once enough photos are approved (value of Onboarding_Checks__c)
export const PHOTOS_CHECK = "At least 6 photos uploaded";
export const PHOTOS_CHECK_MIN = 6;

const REF = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
export const validRef = (ref) => typeof ref === "string" && REF.test(ref);

// ---------- upload token: <expiry>.<HMAC-SHA256("photos|ref|expiry")> ----------
const b64url = (b) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const sign = (secret, ref, exp) => b64url(createHmac("sha256", secret).update(`photos|${ref}|${exp}`).digest());

export function uploadToken(secret, ref, days = 7, now = Date.now()) {
  const exp = Math.floor(now / 1000) + Math.round(days * 86400);
  return { token: `${exp}.${sign(secret, ref, exp)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

// → {ok: true, expiresAt} | {ok: false, reason: "invalid" | "expired"}
export function checkUploadToken(secret, ref, token, now = Date.now()) {
  const m = /^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(String(token || ""));
  if (!secret || !validRef(ref) || !m) return { ok: false, reason: "invalid" };
  const want = Buffer.from(sign(secret, ref, m[1]));
  if (!timingSafeEqual(want, Buffer.from(m[2]))) return { ok: false, reason: "invalid" };
  if (Number(m[1]) * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, expiresAt: new Date(Number(m[1]) * 1000).toISOString() };
}

// ---------- presigned URLs (SigV4, query string) ----------
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

export function presign(method, key, { expires = PUT_EXPIRES, headers = {}, bucket = BUCKET(), region = process.env.AWS_REGION, now = new Date(), creds = process.env } = {}) {
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const h = { host, ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])) };
  const signed = Object.keys(h).sort();
  const q = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${creds.AWS_ACCESS_KEY_ID}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": signed.join(";"),
    ...(creds.AWS_SESSION_TOKEN ? { "X-Amz-Security-Token": creds.AWS_SESSION_TOKEN } : {}),
  };
  const query = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join("&");
  const path = "/" + key.split("/").map(enc).join("/");
  const request = [method, path, query, signed.map((k) => `${k}:${h[k]}\n`).join(""), signed.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, createHash("sha256").update(request).digest("hex")].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${creds.AWS_SECRET_ACCESS_KEY}`, day), region), "s3"), "aws4_request");
  return `https://${host}${path}?${query}&X-Amz-Signature=${createHmac("sha256", kSigning).update(toSign).digest("hex")}`;
}

// ---------- JPEG metadata stripping (defense in depth: the upload page already re-encodes) ----------
// Drops APP1 (EXIF incl. GPS, XMP), APP3–APP13 and APP15 (IPTC, maker notes …) and comments.
// Keeps APP0 (JFIF), APP2 (ICC colour profile) and APP14 (Adobe colour transform). Pixels untouched.
export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export function stripJpegMetadata(buf) {
  if (!isJpeg(buf)) throw new Error("Not a JPEG");
  const keep = [buf.subarray(0, 2)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error("Malformed JPEG");
    while (buf[i + 1] === 0xff) i++; // fill bytes
    const marker = buf[i + 1];
    if (marker === 0xda || marker === 0xd9) { keep.push(buf.subarray(i)); break; } // start of scan: the rest is image data
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { keep.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    const drop = marker === 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
    if (!drop) keep.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return Buffer.concat(keep);
}

// ---------- S3 helpers ----------
const bodyBuffer = async (r) => Buffer.from(await r.Body.transformToByteArray());
const incomingPrefix = (ref) => `incoming/${ref}/`;
const photosPrefix = (ref) => `photos/${ref}/`;

export async function readIndex(ref) {
  if (!photosEnabled() || !validRef(ref)) return null;
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET(), Key: `${photosPrefix(ref)}index.json` }));
    return JSON.parse((await bodyBuffer(r)).toString());
  } catch (e) {
    if (e.name !== "NoSuchKey") console.warn(`photos index ${ref}: ${e.name}`);
    return null;
  }
}

async function writeIndex(ref, photos, cover) {
  const Key = `${photosPrefix(ref)}index.json`;
  if (!photos.length) {
    await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET(), Delete: { Objects: [{ Key }] } }));
    return null;
  }
  const index = { ref, cover: photos.some((p) => p.name === cover) ? cover : photos[0].name, photos, updatedAt: new Date().toISOString() };
  await s3.send(new PutObjectCommand({ Bucket: BUCKET(), Key, Body: JSON.stringify(index), ContentType: "application/json", CacheControl: "public, max-age=60" }));
  return index;
}

async function listIncoming(ref) {
  const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: incomingPrefix(ref), MaxKeys: 1000 }));
  return (r.Contents || []).sort((a, b) => a.LastModified - b.LastModified);
}

// Adds photos (absolute URLs, cover first) to listings that have approved photos
export async function withPhotos(listings, siteUrl) {
  if (!photosEnabled() || !siteUrl) return listings;
  await Promise.all(listings.map(async (l) => {
    const urls = photoUrls(await readIndex(l.reference), siteUrl);
    if (urls) l.photos = urls; // absent (not empty) when none, so content hashes of photo-less ads don't change
  }));
  return listings;
}

// Limited parallelism for S3 copies
async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function invalidate(ref) {
  const id = process.env.SITE_DISTRIBUTION_ID;
  if (!id) return null;
  try {
    const { CloudFrontClient, CreateInvalidationCommand } = await import("@aws-sdk/client-cloudfront");
    await new CloudFrontClient({}).send(new CreateInvalidationCommand({
      DistributionId: id,
      InvalidationBatch: { CallerReference: `photos-${ref}-${Date.now()}`, Paths: { Quantity: 1, Items: [`/photos/${ref}/*`] } },
    }));
    return "requested";
  } catch (e) {
    console.warn(`CloudFront invalidation failed: ${e.message}`);
    return `failed: ${e.message}`;
  }
}

// ---------- Salesforce side effects ----------
async function property(sf, ref) {
  return (await sf.query(`SELECT Id, Name, Reference__c, Status, Onboarding_Checks__c FROM Asset WHERE ${PROPERTY_WHERE} AND Reference__c = ${soqlString(ref)} LIMIT 1`))[0] || null;
}

// Photos changed: re-queue the property's portal ads (what the "property edit" flow does), and tick the
// onboarding item once there are enough photos. Never unticks: on a published property that would make it
// incomplete, and the Cannot_Publish_Incomplete rule refuses the save. The agent unticks by hand if needed.
async function afterChange(sf, p, count) {
  const out = { requeued: 0, onboarding: "unchanged" };
  const ads = await sf.query(`SELECT Id FROM Asset WHERE ParentId = ${soqlString(p.Id)} AND Status != 'Removed' AND Sync_Status__c != 'Pending'`);
  for (const a of ads) { await sf.update("Asset", a.Id, { Sync_Status__c: "Pending" }); out.requeued++; }
  const checks = (p.Onboarding_Checks__c || "").split(";").filter(Boolean);
  if (count >= PHOTOS_CHECK_MIN && !checks.includes(PHOTOS_CHECK)) {
    try {
      await sf.update("Asset", p.Id, { Onboarding_Checks__c: [...checks, PHOTOS_CHECK].join(";") });
      out.onboarding = `ticked "${PHOTOS_CHECK}"`;
    } catch (e) {
      out.onboarding = `not ticked: ${e.message.slice(0, 300)}`;
    }
  } else if (count < PHOTOS_CHECK_MIN && checks.includes(PHOTOS_CHECK)) {
    out.onboarding = `"${PHOTOS_CHECK}" is ticked but only ${count} photos are published: check it in Salesforce`;
  }
  return out;
}

// ---------- routes ----------
const res = (status, body) => ({ status, body });

// Owner side: token in the link, no x-api-key
export async function photosOwner(sf, cfg, method, path, qs, body) {
  if (!path.startsWith("/photos/") || !["/photos/session", "/photos/upload-url"].includes(path)) return null;
  if (!photosEnabled()) return res(503, { error: "Photo uploads are not configured" });
  const ref = method === "GET" ? qs.ref : body.ref;
  const t = method === "GET" ? qs.t : body.t;
  const tok = checkUploadToken(cfg.photoSecret, ref, t);
  if (!tok.ok) return res(401, { error: tok.reason === "expired" ? "Link expired" : "Invalid link", reason: tok.reason });
  const p = await property(sf, ref);
  if (!p) return res(404, { error: "Property not found" });

  if (method === "GET" && path === "/photos/session") {
    return res(200, { ref: p.Reference__c, title: p.Name, expiresAt: tok.expiresAt, maxFiles: MAX_FILES, maxBytes: MAX_BYTES, types: Object.keys(PHOTO_TYPES) });
  }
  if (method === "POST" && path === "/photos/upload-url") {
    const files = Array.isArray(body.files) ? body.files : [];
    if (!files.length) return res(400, { error: "Send files: [{name, type, size}]" });
    if (files.length > MAX_FILES) return res(400, { error: `At most ${MAX_FILES} files per request` });
    const bad = files.map((f, i) => {
      if (!PHOTO_TYPES[f?.type]) return { i, name: f?.name, error: "type must be JPEG, PNG, HEIC or WebP" };
      if (!Number.isInteger(f.size) || f.size < 1 || f.size > MAX_BYTES) return { i, name: f?.name, error: `size must be 1 B to ${MAX_BYTES / 1048576} MB` };
      return null;
    }).filter(Boolean);
    if (bad.length) return res(400, { error: "Some files are not accepted", files: bad });
    const waiting = (await listIncoming(ref)).length;
    if (waiting + files.length > MAX_INCOMING) return res(429, { error: `Too many photos waiting for review (${waiting}). Ask the agency.` });
    const uploads = files.map((f) => {
      const key = `${incomingPrefix(ref)}${randomUUID()}.${PHOTO_TYPES[f.type]}`;
      const headers = { "content-type": f.type, "content-length": f.size };
      return { name: String(f.name || "").slice(0, 200), key, method: "PUT", url: presign("PUT", key, { headers }), headers: { "content-type": f.type }, expiresIn: PUT_EXPIRES };
    });
    return res(200, { uploads });
  }
  return res(405, { error: "Method not allowed" });
}

// Agent side: behind x-api-key
export async function photosAdmin(sf, cfg, method, path, qs, body) {
  if (!["/photos/link", "/photos/incoming", "/photos/approve", "/photos/remove"].includes(path)) return null;
  if (!photosEnabled()) return res(503, { error: "Photo uploads are not configured" });
  const ref = method === "GET" ? qs.ref : body.ref;
  if (!validRef(ref)) return res(400, { error: "Send ref (property reference, e.g. CD-2026-019)" });
  const p = await property(sf, ref);
  if (!p) return res(404, { error: "Property not found" });

  if (method === "POST" && path === "/photos/link") {
    const days = body.days == null ? 7 : Number(body.days);
    if (!(days > 0 && days <= 30)) return res(400, { error: "days must be between 1 and 30" });
    if (!cfg.siteUrl) return res(503, { error: "SITE_URL not set" });
    const { token, expiresAt } = uploadToken(cfg.photoSecret, ref, days);
    const url = `${cfg.siteUrl.replace(/\/$/, "")}/upload.html?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(token)}`;
    return res(200, { ref, title: p.Name, url, expiresAt });
  }

  if (method === "GET" && path === "/photos/incoming") {
    const incoming = (await listIncoming(ref)).map((o) => ({
      key: o.Key, name: o.Key.slice(incomingPrefix(ref).length), size: o.Size, uploadedAt: o.LastModified,
      previewUrl: presign("GET", o.Key, { expires: PREVIEW_EXPIRES }),
    }));
    const index = await readIndex(ref);
    return res(200, { ref, title: p.Name, incoming, published: index ? { ...index, urls: photoUrls(index, cfg.siteUrl) } : null });
  }

  const short = (k) => String(k || "").replace(/^.*\//, "");
  const index = (await readIndex(ref)) || { photos: [], cover: null };
  let photos = index.photos.slice();
  let cover = index.cover;

  if (method === "POST" && path === "/photos/approve") {
    const keys = Array.isArray(body.keys) ? body.keys.map((k) => incomingPrefix(ref) + short(k)) : [];
    if (!keys.length && !body.cover) return res(400, { error: "Send keys: [incoming keys, in display order], optional cover" });
    const waiting = new Set((await listIncoming(ref)).map((o) => o.Key));
    const unknown = keys.filter((k) => !waiting.has(k));
    if (unknown.length) return res(404, { error: "Not in incoming", keys: unknown });
    if (photos.length + keys.length > MAX_PUBLISHED) return res(400, { error: `At most ${MAX_PUBLISHED} published photos per property` });

    // Names follow the order given (a skipped file leaves a gap in the numbers; index.json holds the order)
    const last = Math.max(0, ...photos.map((x) => parseInt(x.name, 10) || 0));
    const results = await mapLimit(keys, 6, async (key, i) => {
      const name = `${String(last + i + 1).padStart(2, "0")}.jpg`;
      const src = await bodyBuffer(await s3.send(new GetObjectCommand({ Bucket: BUCKET(), Key: key })));
      if (!isJpeg(src)) return { key, error: "not a JPEG (the upload page converts photos to JPEG): skipped" };
      let clean;
      try { clean = stripJpegMetadata(src); } catch (e) { return { key, error: `${e.message}: skipped` }; }
      await s3.send(new PutObjectCommand({ Bucket: BUCKET(), Key: photosPrefix(ref) + name, Body: clean, ContentType: "image/jpeg", CacheControl: "public, max-age=86400" }));
      return { key, name, bytes: clean.length };
    });
    const approved = results.filter((r) => r.name).map(({ key, name }) => ({ key, name }));
    photos.push(...results.filter((r) => r.name).map(({ name, bytes }) => ({ name, bytes })));
    if (body.cover) cover = approved.find((a) => a.key === incomingPrefix(ref) + short(body.cover))?.name || short(body.cover);
    const saved = await writeIndex(ref, photos, cover);
    if (approved.length) await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET(), Delete: { Objects: approved.map((a) => ({ Key: a.key })) } }));
    const salesforce = await afterChange(sf, p, photos.length);
    return res(200, { ref, approved, skipped: results.filter((r) => r.error).map(({ key, error }) => ({ key, error })), index: saved, urls: photoUrls(saved, cfg.siteUrl), cdn: await invalidate(ref), salesforce });
  }

  if (method === "POST" && path === "/photos/remove") {
    const names = (Array.isArray(body.names) ? body.names : []).map(short);
    const discard = (Array.isArray(body.incoming) ? body.incoming : []).map((k) => incomingPrefix(ref) + short(k));
    if (!names.length && !discard.length) return res(400, { error: "Send names: [published photo names] and/or incoming: [keys to discard]" });
    const unknown = names.filter((nm) => !photos.some((x) => x.name === nm));
    if (unknown.length) return res(404, { error: "Not published", names: unknown });
    const objects = [...names.map((nm) => ({ Key: photosPrefix(ref) + nm })), ...discard.map((Key) => ({ Key }))];
    await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET(), Delete: { Objects: objects } }));
    let saved = index.photos.length ? index : null, salesforce = null, cdn = null;
    if (names.length) {
      photos = photos.filter((x) => !names.includes(x.name));
      saved = await writeIndex(ref, photos, cover);
      salesforce = await afterChange(sf, p, photos.length);
      cdn = await invalidate(ref);
    }
    return res(200, { ref, removed: names, discarded: discard, index: saved, urls: photoUrls(saved, cfg.siteUrl), cdn, salesforce });
  }

  return res(405, { error: "Method not allowed" });
}
