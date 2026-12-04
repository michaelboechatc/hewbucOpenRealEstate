# Data model

![Data model](data-model.png)

Starter allows one custom object (taken by Knowledge in a trial) and 25 custom fields per object, so the kit uses standard objects only. Source of truth for every field: `scripts/build/generate_metadata.py`.

| Business thing | Object | Key fields |
|---|---|---|
| Owner or buyer household | Account | standard only |
| People | Contact | standard only |
| Property type ("T4 House") | Product2, Family = `Property` | `Property_Type__c`, `Typology__c` (bedrooms are derived from the typology) |
| Agency service | Product2, Family = `Agency Service` | price in the Standard Price Book, payment link in `DisplayUrl` |
| Property | Asset, `ParentId` = null | standard: `Name` (headline), `AccountId` (owner), `Product2Id` (type), `Price`, `Status`, `Description`. Custom: reference, listing type, area, bathrooms, floor, address, zone, energy rating, 10 feature checkboxes, `Onboarding_Checks__c`, `Portals__c`, `Missing_for_Portals__c` (formula) |
| Portal ad | Asset, `ParentId` = the property | standard: `Name`, `Status` (portal status), `SerialNumber` (portal advert id), `Description` (last sync error). Custom: `Portal__c`, `Listing_URL__c`, `Sync_Status__c`, `Synced_Hash__c`, `Reference__c` (`IMOVIRTUAL-CD-2026-028`) |
| Enquiry | Lead | interest type, budget, zone, property type, typology, financing, `Property_of_Interest__c` → Asset |
| Viewing / Meet me call | Event | standard, `WhoId` = the lead |
| Deal | Opportunity | `Deal_Type__c`, `Property__c` → Asset, commission % / months, commission + VAT formulas, tenant income, effort rate, `Rental_Checks__c` / `Purchase_Checks__c` (multi-select), checklist progress / complete, notes |
| Photos | S3 (outside Salesforce) | filed under the property's reference; no fields |

## Field budget

| Object | Custom fields |
|---|---|
| Asset | 25 / 25 (property 20, ad 4, shared reference 1) |
| Opportunity | 14 / 25 |
| Lead | 7 / 25 |
| Product2 | 2 / 25 |

Properties and ads share Asset, so every query, list view and report tells them apart with `ParentId` (null = property). `Missing_for_Portals__c` is empty for ads, and the `Cannot_Publish_Incomplete` rule only applies to properties.

Deleted custom fields keep counting against the 25 until they're erased (Object Manager → object → Fields & Relationships → Deleted Fields → Erase).
