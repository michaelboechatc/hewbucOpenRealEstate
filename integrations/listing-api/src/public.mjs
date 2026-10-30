// What the public website may see. Shared by the Lambda (/public/*) and site/build.mjs.
// Never add owner, address, commission, mediation or Salesforce IDs here.

import { FEATURES, PROPERTY_WHERE, bedroomsOf, featuresOf } from "./listings.mjs";
import { photoUrls } from "./photo-urls.mjs";

export const PUBLIC_LISTING_SOQL =
  "SELECT Reference__c, Name, Description, Listing_Type__c, Status, Product2.Property_Type__c, Product2.Typology__c, " +
  `Price, Net_Area__c, Bathrooms__c, Floor__c, Zone__c, Energy_Rating__c, ${Object.keys(FEATURES).join(", ")} FROM Asset ` +
  `WHERE ${PROPERTY_WHERE} AND Status IN ('Published', 'Reserved') ` +
  "AND Portals__c INCLUDES ('Website') ORDER BY LastModifiedDate DESC LIMIT 200";

// Services sold through Salesforce Pay Now: paste each payment link into the product's Display URL
export const PUBLIC_SERVICE_SOQL =
  "SELECT ProductCode, Name, Description, DisplayUrl, (SELECT UnitPrice FROM PricebookEntries WHERE IsActive = true " +
  "AND Pricebook2.IsStandard = true LIMIT 1) FROM Product2 WHERE Family = 'Agency Service' AND IsActive = true ORDER BY ProductCode";

export function toPublicListing(a) {
  const t = a.Product2 || {};
  return {
    reference: a.Reference__c,
    title: a.Name,
    operation: a.Listing_Type__c === "Rent" ? "rent" : "sale",
    status: a.Status,
    propertyType: t.Property_Type__c,
    typology: t.Typology__c,
    bedrooms: bedroomsOf(t.Typology__c),
    bathrooms: a.Bathrooms__c,
    price: a.Price,
    netArea: a.Net_Area__c,
    floor: a.Floor__c,
    features: featuresOf(a),
    zone: a.Zone__c,
    energyRating: a.Energy_Rating__c,
    description: { pt: a.Description },
  };
}

// Approved photos (photos/<ref>/index.json) → cover + photo URLs on the website
export function withPublicPhotos(listing, index, siteUrl) {
  const photos = photoUrls(index, siteUrl);
  return photos ? { ...listing, cover: photos[0], photos } : listing;
}

export function toPublicService(p) {
  const url = p.DisplayUrl && /^https:\/\//.test(p.DisplayUrl) ? p.DisplayUrl : null;
  return {
    code: p.ProductCode,
    name: p.Name,
    description: p.Description,
    price: p.PricebookEntries?.records?.[0]?.UnitPrice ?? null,
    payUrl: url,
  };
}
