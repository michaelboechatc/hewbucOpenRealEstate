// Read properties (top-level Assets) from Salesforce and shape them for portals.
import { soqlString } from "./salesforce.mjs";

// Approved photos (S3) are attached here. Loaded lazily: site/build.mjs imports this module without the AWS SDK.
const withPhotos = async (listings) => (await import("./photos.mjs")).withPhotos(listings, process.env.SITE_URL);

export const PORTALS = ["Idealista", "Imovirtual", "Casa SAPO", "SUPERCASA", "Website"];

// Key-feature checkboxes on the property (Asset) → feature names used by the portals and the website
export const FEATURES = {
  Pool__c: "Pool", Garden__c: "Garden", Parking__c: "Parking", Elevator__c: "Elevator",
  Air_Conditioning__c: "Air conditioning", Central_Heating__c: "Central heating",
  Terrace_Balcony__c: "Terrace / balcony", Furnished__c: "Furnished",
  Sea_River_View__c: "Sea / river view", Equipped_Kitchen__c: "Equipped kitchen",
};

// A property is a top-level Asset; its Product2 is the generic type ("T1 Apartment"), its Account the owner.
// Portal publications are child Assets (ParentId = the property).
export const PROPERTY_WHERE = "ParentId = null AND Product2.Family = 'Property'";
const FIELDS = [
  "Id", "Name", "Reference__c", "Description", "Status", "Listing_Type__c", "Price", "AccountId",
  "Product2.Name", "Product2.Property_Type__c", "Product2.Typology__c", "Net_Area__c", "Bathrooms__c",
  "Floor__c", "Address__c", "Zone__c", "Energy_Rating__c", "Portals__c", "Missing_for_Portals__c",
  "LastModifiedDate", ...Object.keys(FEATURES),
].join(", ");

// Properties flagged for a portal and allowed to go live
export async function readyListings(sf, portal) {
  let where = `${PROPERTY_WHERE} AND Status IN ('Ready to Publish', 'Published')`;
  if (portal) where += ` AND Portals__c INCLUDES (${soqlString(portal)})`;
  const rows = await sf.query(`SELECT ${FIELDS} FROM Asset WHERE ${where} ORDER BY LastModifiedDate DESC LIMIT 500`);
  return withPhotos(rows.map(toListing));
}

// By property reference (CD-2026-028) or Salesforce Id
export async function listingById(sf, id) {
  const field = /^02i[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(id) ? "Id" : "Reference__c";
  const rows = await sf.query(`SELECT ${FIELDS} FROM Asset WHERE ${PROPERTY_WHERE} AND ${field} = ${soqlString(id)} LIMIT 1`);
  return rows[0] ? (await withPhotos([toListing(rows[0])]))[0] : null;
}

export const bedroomsOf = (typology) => (typology ? (typology === "T5+" ? 5 : Number(typology.slice(1))) : null);
export const featuresOf = (a) => Object.entries(FEATURES).filter(([f]) => a[f]).map(([, label]) => label);

function toListing(a) {
  const t = a.Product2 || {};
  return {
    salesforceId: a.Id,
    ownerId: a.AccountId,
    reference: a.Reference__c,
    title: a.Name,
    operation: a.Listing_Type__c === "Rent" ? "rent" : "sale",
    status: a.Status,
    propertyType: t.Property_Type__c,
    typology: t.Typology__c,
    bedrooms: bedroomsOf(t.Typology__c),
    bathrooms: a.Bathrooms__c,
    price: a.Price,
    currency: "EUR",
    netArea: a.Net_Area__c,
    floor: a.Floor__c,
    features: featuresOf(a),
    address: a.Address__c,
    zone: a.Zone__c,
    postalCode: (a.Address__c || "").match(/\d{4}-\d{3}/)?.[0] ?? null,
    energyRating: a.Energy_Rating__c,
    description: { pt: a.Description },
    portals: a.Portals__c ? a.Portals__c.split(";") : [],
    missing: a.Missing_for_Portals__c || null,
    updatedAt: a.LastModifiedDate,
  };
}

// Generic XML feed. Feed-based portals (Casa SAPO / SUPERCASA / Idealista via partner)
// each publish their own spec; map these tags to it once you have it.
// Photos use the common <images><image id><url> shape (Kyero style), cover first.
export function toXmlFeed(listings, agency) {
  const x = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const items = listings
    .map(
      (l) => `  <property>
    <id>${x(l.reference)}</id>
    <date>${x(l.updatedAt)}</date>
    <operation>${x(l.operation)}</operation>
    <type>${x(l.propertyType)}</type>
    <typology>${x(l.typology)}</typology>
    <price currency="EUR">${x(l.price)}</price>
    <bedrooms>${x(l.bedrooms)}</bedrooms>
    <bathrooms>${x(l.bathrooms)}</bathrooms>
    <area unit="m2" kind="net">${x(l.netArea)}</area>
    <floor>${x(l.floor)}</floor>
    <location><address>${x(l.address)}</address><zone>${x(l.zone)}</zone><postal_code>${x(l.postalCode)}</postal_code><country>PT</country></location>
    <energy_rating>${x(l.energyRating)}</energy_rating>
    <features>${l.features.map((f) => `<feature>${x(f)}</feature>`).join("")}</features>
    <title lang="pt">${x(l.title)}</title>
    <description lang="pt">${x(l.description.pt)}</description>
    <images>${(l.photos || []).map((u, i) => `<image id="${i + 1}"${i === 0 ? ' cover="true"' : ""}><url>${x(u)}</url></image>`).join("")}</images>
  </property>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed agency="${x(agency.name)}" ami="${x(agency.ami)}" generated="${new Date().toISOString()}">
${items}
</feed>
`;
}
