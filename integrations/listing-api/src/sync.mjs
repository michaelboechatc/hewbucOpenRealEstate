// Sync job: decide per (property, portal) what to do, and record the result on the
// Portal Publication (Asset) control flags.
//
//   Sync_Status__c  Pending | Synced | Error   (a Salesforce flow sets Pending when the property changes)
//   Synced_Hash__c  fingerprint of what was last sent; skips ads whose content didn't change
//   Sync_Error__c   last error message
import { createHash } from "node:crypto";
import { soqlString } from "./salesforce.mjs";
import { readyListings, listingById } from "./listings.mjs";
import { sendToPortal, portalListingId, olxTestMode, OLX_TEST_MAX_ACTIVE } from "./portals.mjs";
import { olxConnected } from "./olx.mjs";

const LIVE_STATES = ["Ready to Publish", "Published"];
const MAX_PER_RUN = 50;

// Only fields a portal shows; editing internal fields doesn't trigger a re-send
export function contentHash(l) {
  const visible = { ...l, salesforceId: undefined, status: undefined, portals: undefined, missing: undefined, updatedAt: undefined };
  return createHash("sha256").update(JSON.stringify(visible)).digest("hex");
}

export async function planSync(sf) {
  const listings = (await readyListings(sf)).filter((l) => !l.missing);
  const assets = await sf.query(
    "SELECT Id, Portal__c, Portal_Listing_Id__c, Portal_Status__c, Sync_Status__c, Synced_Hash__c, Listing_URL__c, Description, " +
      "Product2Id, Product2.ProductCode, Product2.Listing_Status__c, Product2.Portals__c, Product2.IsActive " +
      "FROM Asset WHERE Product2.Family = 'Property' AND Portal_Status__c != 'Removed'"
  );
  const byKey = new Map(assets.map((a) => [`${a.Product2Id}|${a.Portal__c}`, a]));
  const jobs = [];

  // Live properties: publish new ads, update changed or Pending ones
  for (const l of listings) {
    const hash = contentHash(l);
    for (const portal of l.portals) {
      const a = byKey.get(`${l.salesforceId}|${portal}`);
      if (!a) jobs.push({ action: "publish", portal, listing: l, hash });
      else if (a.Sync_Status__c === "Error" || (a.Sync_Status__c === "Pending" && a.Synced_Hash__c !== hash)) {
        jobs.push({ action: a.Synced_Hash__c ? "update" : "publish", portal, listing: l, hash, asset: a });
      } else if (a.Sync_Status__c === "Pending") {
        jobs.push({ action: "skip", portal, listing: l, hash, asset: a }); // touched, but nothing visible changed
      }
    }
  }

  // Ads to take down: property sold / rented / withdrawn / inactive, or portal unticked
  for (const a of assets) {
    const p = a.Product2;
    const portalTicked = (p.Portals__c || "").split(";").includes(a.Portal__c);
    if (!p.IsActive || !LIVE_STATES.includes(p.Listing_Status__c) || !portalTicked) {
      jobs.push({ action: "remove", portal: a.Portal__c, ref: p.ProductCode, asset: a });
    }
  }
  return jobs;
}

export async function runSync(sf, cfg, { dryRun = false, property = null } = {}) {
  let jobs = await planSync(sf);
  if (property) jobs = jobs.filter((j) => [j.listing?.reference, j.listing?.salesforceId, j.ref, j.asset?.Product2Id].includes(property));
  const summary = { planned: jobs.length, publish: 0, update: 0, remove: 0, skip: 0, errors: 0, results: [] };
  if (dryRun) {
    summary.results = jobs.map((j) => ({ action: j.action, portal: j.portal, ref: j.listing?.reference || j.ref }));
    return summary;
  }

  // OLX test account: never more than 5 active Imovirtual adverts
  const olx = cfg.imovirtual;
  const olxLive = olxConnected(olx, cfg.imovirtualToken);
  let olxActive = 0;
  if (olxLive && olxTestMode(olx)) {
    const active = await sf.query("SELECT Description FROM Asset WHERE Portal__c = 'Imovirtual' AND Portal_Status__c != 'Removed'");
    olxActive = active.filter((a) => remoteIdFrom(a)).length;
  }

  for (const job of jobs.slice(0, MAX_PER_RUN)) {
    const ref = job.listing?.reference || job.ref;
    // Connected to OLX but auto-sync off: leave Imovirtual ads alone (managed through /olx/adverts)
    if (olxLive && job.portal === "Imovirtual" && olx.autoSync !== true) {
      summary.skip++;
      summary.results.push({ action: "skip", portal: job.portal, ref, reason: "Imovirtual auto-sync off (use /olx/adverts)" });
      continue;
    }
    if (olxLive && olxTestMode(olx) && job.portal === "Imovirtual" && job.action === "publish" && !(job.asset && remoteIdFrom(job.asset))) {
      if (olxActive >= OLX_TEST_MAX_ACTIVE) {
        summary.skip++;
        summary.results.push({ action: "skip", portal: job.portal, ref, reason: `OLX test account limit: ${OLX_TEST_MAX_ACTIVE} active adverts` });
        continue;
      }
      olxActive++;
    }
    const extId = job.asset?.Portal_Listing_Id__c || portalListingId(job.portal, ref);
    const now = new Date().toISOString();
    try {
      if (job.action === "skip") {
        await sf.update("Asset", job.asset.Id, { Sync_Status__c: "Synced", Last_Sync__c: now });
      } else {
        const listing = job.listing || (await listingById(sf, ref));
        const existing = job.asset ? { url: job.asset.Listing_URL__c, remoteId: remoteIdFrom(job.asset) } : null;
        const r = await sendToPortal(job.action, job.portal, listing, existing, cfg);

        if (job.action === "publish" && listing.status === "Ready to Publish" && r.status === "Published") {
          await sf.update("Product2", listing.salesforceId, { Listing_Status__c: "Published" }); // before the Asset, see flow
        }
        const owner = job.asset ? null : (await sf.query(`SELECT Owner__c FROM Product2 WHERE Id = ${soqlString(listing.salesforceId)}`))[0]?.Owner__c;
        await sf.upsert("Asset", "Portal_Listing_Id__c", extId, {
          ...(job.asset ? {} : { Name: `${job.portal} · ${ref}`, Product2Id: listing.salesforceId, AccountId: owner, Portal__c: job.portal }),
          Portal_Status__c: r.status,
          ...(r.url ? { Listing_URL__c: r.url } : {}),
          ...(r.status === "Published" && job.action === "publish" ? { Published_On__c: now.slice(0, 10) } : {}),
          ...(r.remoteId ? { Description: `remoteId:${r.remoteId}` } : {}),
          Sync_Status__c: "Synced",
          Synced_Hash__c: job.action === "remove" ? null : job.hash,
          Sync_Error__c: r.mode === "dry-run" ? "Dry run: portal credentials not configured" : null,
          Last_Sync__c: now,
        });
        summary.results.push({ action: job.action, portal: job.portal, ref, mode: r.mode, status: r.status });
      }
      summary[job.action]++;
    } catch (err) {
      summary.errors++;
      summary.results.push({ action: job.action, portal: job.portal, ref, error: err.message });
      await sf
        .upsert("Asset", "Portal_Listing_Id__c", extId, { Sync_Status__c: "Error", Sync_Error__c: err.message.slice(0, 255), Last_Sync__c: now })
        .catch((e) => console.error("Could not record sync error", e));
    }
  }
  summary.remaining = Math.max(0, jobs.length - MAX_PER_RUN);
  return summary;
}

// The portal's own advert id is kept in the Asset's standard Description field ("remoteId:<id>")
export const remoteIdFrom = (a) => (a.Description || "").match(/remoteId:(\S+)/)?.[1] ?? null;
