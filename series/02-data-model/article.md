# Salesforce Starter has no room for a "Property" object. Here's the data model I built instead.

> W1 of the series, for Fri 6 Nov 2026. ~1,600 words with tables (the intro body was about the same). Data model as it is in `force-app` after the move from Product to Asset (commit "Move properties from Product2 to Asset").
> Plan, visuals and CTA: [plan.md](plan.md). Tuesday follow-up: [followup-2026-11-10.md](followup-2026-11-10.md).

![Casa Douro data model](data-model.png)

My first data model for Casa Douro was wrong, and it took a full build to see why.

Last Friday I showed the architecture of a complete real estate CRM on **Salesforce Starter Suite**, the cheapest plan. This week is the foundation under it: where a property, an owner, an enquiry and a deal actually live when the plan gives you almost no room to add your own.

## The constraint

Every CRM project starts with "let's create a Property object". On Starter you can't, or not really:

- **One custom object per org**, and in my trial it was already taken by Knowledge.
- **25 custom fields per object.** That's the whole budget for everything the business needs to track on that record.
- **No custom code**, so no clever logic to make up for a thin model.

So the question isn't "what objects do I need?". It's "which standard object already behaves like the thing I'm modelling?"

## The model in one picture

| The business thing | Lives in | Why there |
|---|---|---|
| Owner or buyer household ("Família Costa") | **Account** | Households and companies own properties and sign deals |
| The people (Rui and Ana) | **Contact** | Standard, on their household |
| Property type ("T4 House") | **Product**, family *Property* | A catalogue entry: many properties share one type |
| Paid service (valuation, €150) | **Product**, family *Agency Service* | A real catalogue item, with a price and a payment link |
| The property itself | **Asset** | A unique thing a customer owns. Exactly what an Asset is |
| One ad on one portal | **Asset**, child of the property | The hierarchy is built in, so no extra object |
| An enquiry | **Lead** | Linked to the property it came from |
| A viewing or "Meet me" call | **Event** | In the agent's calendar, linked to the lead |
| A sale or a rental | **Opportunity** | Stages, amounts and forecasting come for free |

No custom objects. Four objects carry custom fields; Account, Contact and Event carry none.

## Why a property is an Asset

Salesforce describes an Asset as a specific item a customer owns: one serial-numbered machine, one installed system. A flat in Cedofeita is the same idea. It's unique, it has an owner, and it goes through a life of its own.

Look at what Asset gives you before you add a single field:

- **Account** = the owner.
- **Product** = the type, so "T4 House" and its typology come along.
- **Price** = sale price or monthly rent.
- **Status** = the listing's life: Draft → Ready to Publish → Published → Reserved → Sold or Rented (or Withdrawn).
- **Name** = the headline the portals show, **Description** = the ad text.
- **Parent Asset** = a hierarchy, which turned out to be the most useful field of all (more below).

That's six things I'd otherwise have spent custom fields on.

![Property record: standard fields first, then portal readiness, onboarding, details and key features](property-details.png)

## Why Product became types and services

My first version put the properties on **Product**. It works on day one: Product has a name, a description and a price list.

Then the agency wanted to sell services online (valuation, photos and virtual tour, energy certificate), and services are products too. Now the houses and the services were fighting over the same 25 fields, and a "product" that can only be sold once, has an owner and gets reserved by a deal is not a catalogue item. Every query needed a filter, and every new property field took a slot the services might need.

So I moved the properties to Asset, a week before the first article went out. **Product** now does what it's built for:

- **Property types**: twelve rows (*T0 Apartment* to *T5+ House*, plus shop, land plot and garage), with two custom fields: Property Type and Typology. A T3 has 3 bedrooms, so bedrooms cost zero fields; the website and the portal feeds work it out from the typology.
- **Agency services**: six rows with their price in the standard price list and the payment link in the standard *Display URL* field. The website reads both, so changing a price is a Salesforce edit.

The lesson I'd pass on: when two kinds of record share one object on Starter, they share one field budget. Choose the object by behaviour, not by which one has a price field.

## Portal ads are child Assets

Each property is published on up to five places: Idealista, Imovirtual, Casa SAPO, SUPERCASA and the agency's own website. Each ad has its own status, link and sync state. That's a list of records under the property, which normally means a custom object.

Instead, each ad is a **child Asset** whose Parent is the property. It reuses the standard fields again:

- **Name** = "Imovirtual · CD-2026-019"
- **Status** = the portal's status (Published, Paused, Rejected, Removed)
- **Serial Number** = the portal's own advert ID
- **Description** = the last sync error, if there is one

On top of that, only four custom fields: Portal, Listing URL, Sync Status and a fingerprint of what was last sent, so unchanged ads are skipped. A flow marks every ad *Pending* when someone edits the property, and the integration picks them up within 15 minutes.

On the property page it reads naturally: the ads, the deals and the interested leads, all in related lists.

![Property related lists: 5 portal ads, 1 deal, 3 interested leads](property-related.png)

## Spending 25 fields

Property and ads share Asset, so they share its 25 custom fields. All 25 are used:

| What | Fields |
|---|---|
| Reference (shared by property and ad) | 1 |
| Listing type, area, bathrooms, floor, address, zone, energy rating | 7 |
| Key features: pool, garden, parking, elevator, air con, heating, terrace, furnished, view, kitchen | 10 |
| Onboarding checks, publish-on list, "Missing for Portals" formula | 3 |
| Ad only: portal, listing URL, sync status, fingerprint | 4 |
| **Total** | **25** |

Five habits made it fit:

1. **Standard fields first.** Owner, type, price, status, headline, description, hierarchy and advert ID all use fields Salesforce already has.
2. **Checklists in one field, not one field per item.** The onboarding list (owner ID and NIF, mediation contract, Caderneta Predial, energy certificate, and so on) has 17 items, different for sale and rent. It's one multi-select field, filled by a guided screen. The buyer and tenant checks on the deal are 20 items in two fields. As checkboxes, that would be 37 fields.
3. **Formulas over stored values.** *Missing for Portals* lists what's still needed ("Energy rating; Onboarding checklist: 7 open;") and a validation rule won't publish a property until it's empty. Commission, VAT and the tenant's effort rate on the deal are formulas too.
4. **Derive, don't store.** Bedrooms come from the typology. Leads per property are a related list, not a counter.
5. **Heavy things live outside.** Photos sit in cloud storage, filed under the property's reference, so they need no fields at all.

**A test of the budget: e-signature.** The next thing I wanted was the mediation contract signed online. In Portugal the owner has to sign it before a property can be advertised. With Asset full, the design spends no field at all:

- the agent asks for the contract with a standard **Task** on the property;
- the contract is pre-filled from the property and the owner in **altaFlow** (my proof of concept), and the agent and then the owner sign it;
- the signed PDF comes back as a **File** on the property, with an archive copy in storage, and the checklist item *Mediation contract signed* ticks itself.

The owner's tax and ID numbers stay inside the signed PDF, not in Salesforce fields. For about ten contracts a month it should cost somewhere around €15 to €20. It's a design for now, not built yet; the integration article will show how the PDF comes back.

The key features did get one checkbox each. They're the fields agents filter on in list views and the portals map one to one, so I paid for them.

What didn't make it: condition, gross area and an English description. In the first version the ads were already Assets, with eleven fields of their own: advert ID, portal status, sync error, publish date, last sync, views, leads received and more. To make room for the properties, seven of them went. Three moved to standard fields (Serial Number, Status, Description); views, leads received and the two dates were dropped. That's the trade-off, and I'd make it again for a small agency.

The other objects have room to spare: the deal uses 14 fields, the lead 7, the types 2.

## Where this model stops

The honest part:

- **Asset is full.** The next property field means removing one. And a deleted field keeps counting against the 25 until you erase it in Setup.
- **Two kinds of record share one object.** Properties and ads are told apart by whether they have a parent. Every list view, report and integration query has to filter on it.
- **Moving data between objects is real work.** Changing my mind cost a rebuild of the fields, the flows, the integration and the demo data. Doing it before going live was cheap; doing it with a year of data wouldn't be.
- **Richer needs outgrow it.** Developments with many units, rental management with monthly charges or a big English-speaking market will want more objects and more fields. That's Pro Suite territory.

For a team of up to about ten agents and a few hundred listings, it holds.

## What I'd tell a small business

- **Start from the business nouns, then find the standard object that behaves like each one.** Owners, properties, enquiries, deals. Not "what fields do I want".
- **Count your fields before you build.** On Starter, the field budget is the design.
- **Keep files out of the CRM.** Photos, PDFs and floor plans belong in storage, linked by reference.
- **Get the model right before the data arrives.** It's the one decision that gets more expensive every week.

## Next Friday

13 Nov: **the process**. From the first enquiry to a signed deal: guided stages, the checklist you can't skip, and the automation, all without a line of code inside Salesforce.

If you've modelled something on Starter (or squeezed a business into 25 fields), I'd like to hear how you split it. And if you know someone running a small business on spreadsheets, send this their way.

#Salesforce #StarterSuite #SmallBusiness #CRM #RealEstate #DataModel #SalesforceAdmin

---

## Visuals

1. **Hero:** `data-model.png` (source `data-model.svg`, same style as the intro's architecture diagram).
2. **Property details:** `property-details.png` (frame from the intro tour, 1316 px wide). Re-capture at 1440 px+ for sharper text if there's time; the orange click marker on "Related" is from the GIF.
3. **Property related lists:** `property-related.png` (frame from the intro tour).
4. Optional for the carousel: the 25-field table as a slide.

## Facts to double-check before publishing

- One custom object, taken by Knowledge: true in the October trial; check a paid Starter org says the same.
- 25 custom fields per object: from the trial's limit errors. Field counts in this article match `force-app` today (Asset 25, Opportunity 14, Lead 7, Product 2).
- The org still has the old property fields on Product and two deleted lookups waiting to be erased (see `series/README.md`, launch checklist). Clean up before any screenshot of Product's fields.
- The seven Asset fields removed in the move: `Last_Sync__c`, `Leads_Received__c`, `Portal_Listing_Id__c`, `Portal_Status__c`, `Published_On__c`, `Sync_Error__c`, `Views__c` (git history). Views and leads per ad are gone; don't describe them as current anywhere.
- E-signature paragraph: altaFlow pricing is "from $1.40 per document" (altaFlow pricing page, Nov 2026), but API access is listed only under Enterprise. Get a small-volume quote before keeping "€15 to €20". Design: `docs/e-signature.md`. It's a POC: don't show it as built.
- Salesforce's own wording for Asset ("a specific item a customer owns"): paraphrase, not a quote.
