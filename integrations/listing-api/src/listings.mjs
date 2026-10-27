// Read properties from Salesforce and shape them for portals.
import { soqlString } from "./salesforce.mjs";

export const PORTALS = ["Idealista", "Imovirtual", "Casa SAPO", "SUPERCASA", "Website"];

const FIELDS = [
  "Id", "Name", "ProductCode", "Description", "DisplayUrl", "Listing_Type__c", "Listing_Status__c",
  "Property_Type__c", "Typology__c", "Condition__c", "Price__c", "Gross_Area__c", "Net_Area__c",
  "Bathrooms__c", "Floor__c", "Features__c", "Address__c", "Zone__c", "Energy_Rating__c",
  "Energy_Certificate_No__c", "Description_EN__c", "Portals__c", "Photos_Count__c",
  "Missing_for_Portals__c", "LastModifiedDate",
].join(", ");

// Properties flagged for a portal and allowed to go live
export async function readyListings(sf, portal) {
  let where = "Family = 'Property' AND IsActive = true AND Listing_Status__c IN ('Ready to Publish', 'Published')";
  if (portal) where += ` AND Portals__c INCLUDES (${soqlString(portal)})`;
  const rows = await sf.query(`SELECT ${FIELDS} FROM Product2 WHERE ${where} ORDER BY LastModifiedDate DESC LIMIT 500`);
  return rows.map(toListing);
}

export async function listingById(sf, id) {
  const field = /^[a-zA-Z0-9]{15,18}$/.test(id) ? "Id" : "ProductCode";
  const rows = await sf.query(`SELECT ${FIELDS} FROM Product2 WHERE ${field} = ${soqlString(id)} LIMIT 1`);
  return rows[0] ? toListing(rows[0]) : null;
}

function toListing(p) {
  const bedrooms = p.Typology__c ? (p.Typology__c === "T5+" ? 5 : Number(p.Typology__c.slice(1))) : null;
  return {
    salesforceId: p.Id,
    reference: p.ProductCode,
    title: p.Name,
    operation: p.Listing_Type__c === "Rent" ? "rent" : "sale",
    status: p.Listing_Status__c,
    propertyType: p.Property_Type__c,
    typology: p.Typology__c,
    bedrooms,
    bathrooms: p.Bathrooms__c,
    condition: p.Condition__c,
    price: p.Price__c,
    currency: "EUR",
    grossArea: p.Gross_Area__c,
    netArea: p.Net_Area__c,
    floor: p.Floor__c,
    features: p.Features__c ? p.Features__c.split(";") : [],
    address: p.Address__c,
    zone: p.Zone__c,
    postalCode: (p.Address__c || "").match(/\d{4}-\d{3}/)?.[0] ?? null,
    energyRating: p.Energy_Rating__c,
    energyCertificate: p.Energy_Certificate_No__c,
    description: { pt: p.Description, en: p.Description_EN__c },
    virtualTour: p.DisplayUrl,
    portals: p.Portals__c ? p.Portals__c.split(";") : [],
    photos: p.Photos_Count__c,
    missing: p.Missing_for_Portals__c || null,
    updatedAt: p.LastModifiedDate,
  };
}

// Generic XML feed. Feed-based portals (Casa SAPO / SUPERCASA / Idealista via partner)
// each publish their own spec; map these tags to it once you have it.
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
    <area unit="m2" kind="gross">${x(l.grossArea)}</area>
    <area unit="m2" kind="net">${x(l.netArea)}</area>
    <floor>${x(l.floor)}</floor>
    <location><address>${x(l.address)}</address><zone>${x(l.zone)}</zone><postal_code>${x(l.postalCode)}</postal_code><country>PT</country></location>
    <energy_rating>${x(l.energyRating)}</energy_rating>
    <energy_certificate>${x(l.energyCertificate)}</energy_certificate>
    <features>${l.features.map((f) => `<feature>${x(f)}</feature>`).join("")}</features>
    <title lang="pt">${x(l.title)}</title>
    <description lang="pt">${x(l.description.pt)}</description>
    <description lang="en">${x(l.description.en)}</description>
    <virtual_tour>${x(l.virtualTour)}</virtual_tour>
  </property>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed agency="${x(agency.name)}" ami="${x(agency.ami)}" generated="${new Date().toISOString()}">
${items}
</feed>
`;
}
