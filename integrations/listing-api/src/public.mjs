// What the public website may see. Shared by the Lambda (/public/*) and site/build.mjs.
// Never add owner, address, commission, mediation or Salesforce IDs here.

export const PUBLIC_LISTING_SOQL =
  "SELECT ProductCode, Name, Description, Description_EN__c, Listing_Type__c, Listing_Status__c, Property_Type__c, " +
  "Typology__c, Condition__c, Price__c, Gross_Area__c, Net_Area__c, Bathrooms__c, Floor__c, Features__c, Zone__c, " +
  "Energy_Rating__c, DisplayUrl FROM Product2 " +
  "WHERE Family = 'Property' AND IsActive = true AND Listing_Status__c IN ('Published', 'Reserved') " +
  "AND Portals__c INCLUDES ('Website') ORDER BY LastModifiedDate DESC LIMIT 200";

// Services sold through Salesforce Pay Now: paste each payment link into the product's Display URL
export const PUBLIC_SERVICE_SOQL =
  "SELECT ProductCode, Name, Description, DisplayUrl, (SELECT UnitPrice FROM PricebookEntries WHERE IsActive = true " +
  "AND Pricebook2.IsStandard = true LIMIT 1) FROM Product2 WHERE Family = 'Agency Service' AND IsActive = true ORDER BY ProductCode";

export function toPublicListing(p) {
  const bedrooms = p.Typology__c ? (p.Typology__c === "T5+" ? 5 : Number(p.Typology__c.slice(1))) : null;
  return {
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
    grossArea: p.Gross_Area__c,
    netArea: p.Net_Area__c,
    floor: p.Floor__c,
    features: p.Features__c ? p.Features__c.split(";") : [],
    zone: p.Zone__c,
    energyRating: p.Energy_Rating__c,
    description: { pt: p.Description, en: p.Description_EN__c },
    virtualTour: p.DisplayUrl,
  };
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
