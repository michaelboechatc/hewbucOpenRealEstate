# I built a real estate agency CRM on Salesforce's cheapest plan. Here's what it can (and can't) do.

> **v1 long-form draft (29 Oct 2026).** Superseded by the launch article in [`../06-launch/article.md`](../06-launch/article.md); kept as the source text. `[SCREENSHOT: …]` marks an image that was still to be captured.

---

Most small agencies I talk to in Portugal run on Idealista emails, a shared spreadsheet and a lot of WhatsApp. They know they need a CRM. They also assume Salesforce is for big companies.

So I tested it. I took **Salesforce Starter Suite**, the entry plan for small teams, and built a working setup for a fictional five-agent agency in Porto: *Casa Douro Imóveis*.

Everything is in a public repo, so you can deploy it to your own trial in about 15 minutes: **https://github.com/michaelboechatc/hewbucOpenRealEstate**

[SCREENSHOT: deal record with Path guidance and the Verification Checklist button]

## The surprise: Starter has an API

I expected a point-and-click-only product. Before starting, I'd even written "no API, no deployments" in my notes.

That was wrong. My Starter trial accepted **REST and Metadata API calls** (15,000 a day), so I built the whole thing in VS Code and deployed it from the command line. No clicking through Setup screens, and a fresh trial rebuilds in minutes.

It still has limits, and they shape the design:

- **25 custom fields per object.** You learn to be economical.
- **One custom object**, already taken by Knowledge. No "Property" object.
- **No Connected Apps.** The newer *External Client Apps* work, which is enough for integrations.
- **No custom code in practice.** Anything clever runs outside Salesforce.

If you're used to Enterprise Edition, this feels tight. For a small agency, it turned out to be plenty.

## What the agency gets

### 1. Properties that know if they're ready for the portals

There's no custom object available, so I used two standard ones:

- **Product** is the generic type: *T1 Apartment*, *T2 House*, *Shop / commercial*. Twelve of them cover the agency.
- **Asset** is the actual property. Its Account is the owner, its Product the type, and it has the price, area, energy rating, address and ten key-feature checkboxes (pool, garden, parking, elevator, air con, central heating, terrace, furnished, sea or river view, equipped kitchen).

A formula field, *Missing for Portals*, lists what's still needed before an ad can go live:

> Energy rating; Onboarding checklist: 7 open;

Portuguese ads must show the energy rating, and an agency needs a signed mediation contract before advertising. So a validation rule simply won't let anyone mark a property as *Published* until that list is empty.

Before any of that, the agency has to take the property on. The **Onboarding Checklist** button opens a short guided list, and it changes with the listing type:

- **Always:** owner ID and NIF (AML), signed mediation contract, Caderneta Predial, energy certificate, usage licence, visit and measurements, at least 6 photos.
- **For sale:** Certidão Permanente with no liens, Ficha Técnica da Habitação, condominium no-debt declaration, floor plans, every co-owner or heir on board.
- **For rent:** landlord IBAN, condominium rules, inventory of contents, utility contracts and meter readings, multi-risk insurance.

Open items show up in the same *Missing for Portals* field ("Onboarding checklist: 7 open"), so the same rule blocks publishing.

[SCREENSHOT: property with Missing for Portals filled in]

[SCREENSHOT: onboarding checklist for a property for sale]

### 2. Deals with commission and VAT done for you

Each deal is a purchase or a rental, linked to a property.

- **Sale:** commission % from the deal, or 5% by default.
- **Rental:** months of rent (1 by default).
- **VAT at 23%** and the total are calculated automatically.

A €690,000 sale becomes €34,500 + €7,935 VAT without anyone opening a calculator. For rentals, the deal also shows the tenant's **effort rate** (rent ÷ net income), because most landlords won't go above ~35%.

### 3. A checklist you can't skip

This is the part agency owners liked most when I showed it.

The **Verification Checklist** button opens a guided screen with the checks that actually matter in Portugal:

**Renting:** tenant ID and NIF, last 3 payslips + IRS declaration, employment contract, effort rate, guarantor (*fiador*) or rent insurance, previous landlord reference, deposit (*caução*), lease registered at Finanças, inventory and meter readings.

**Buying:** AML/KYC (Lei 83/2017), source of funds, mortgage approval, Caderneta Predial, Certidão Permanente (no liens), Licença de Utilização, energy certificate, Ficha Técnica da Habitação, condominium debts, IMT and stamp duty, CPCV signed.

Each item explains *what* to check. The deal **cannot move to Contract Signed** until every box is ticked.

[SCREENSHOT: checklist screen flow]

### 4. Stages that tell agents what to do

The pipeline follows how a Portuguese deal actually moves:

New Enquiry → Viewing → Offer / Application → Verification → Negotiation → **Contract Signed** (CPCV or lease) → Closed

Each stage shows guidance and the key fields to fill. When a deal is signed, the property is automatically set to *Reserved*. When it closes, *Sold* or *Rented*.

### 5. Portal publishing, done outside Salesforce

This is where Starter's "no custom code" limit bites, and where it gets interesting.

I built a small **AWS Lambda** (a few cents a month) that talks to Salesforce through the API:

- Every 15 minutes it checks which ads need sending. A flow marks a property's ads *Pending* whenever someone edits it, and a fingerprint skips ads whose content didn't really change.
- It serves an **XML feed** per portal and receives new leads from portals and the website.
- Each ad is a child record of the property in Salesforce, with its **status, URL, the portal's advert ID and the last sync error**. Leads from the ad land on the property's *Interested Leads* list.

The honest part: **portals don't hand out APIs freely.** Imovirtual (OLX Group) has a documented partner API, but you need partner approval. Idealista, Casa SAPO and SUPERCASA work through feeds or partner agreements. The code is ready; the paperwork is the slow bit.

### 6. A "Meet me" button

Every listing gets a **Meet me** link or button for the website. A buyer picks a time and phone or video call. Salesforce creates (or finds) the lead, links it to the property, and puts the call in the agent's calendar. The buyer gets a calendar invite on the spot.

[SCREENSHOT: Meet me form → event in Salesforce calendar]

### 7. Selling services, not houses

Starter includes Commerce, but only one store type: **Pay Now**, payment links rather than an online catalogue. I created the store, and Salesforce then told me: *"Commerce Stores are currently not available in your country or region."* Not in Portugal, not yet.

So the checkout moved to **Stripe Payment Links**, and Salesforce still owns the offer. Valuation report (€150), photos + virtual tour (€290), energy certificate arranged (€180), home staging (€350), deep clean (€220), premium portal boost (€99): each is a product in Salesforce with its price and its payment link. The website reads both from there, so changing a price or a link is a Salesforce edit, not a website change. Buyers pay by card, **MB WAY** or Multibanco and land back on the site with a thank-you message.

### 8. A branded website for about €0 a month

Starter doesn't give you a public listings website, so I built a small one on AWS: brand, logo, listings with filters, property pages and the services page with Pay Now buttons.

- It's static (CloudFront + a private S3 bucket), so it's fast and sits inside AWS's free tier.
- Listings come from Salesforce. Only **public fields** leave the CRM: no owner, address, commission or mediation details.
- Every ad shows the **energy class** and the footer shows the agency's **AMI licence**, both required in Portugal.
- Photos live in a private S3 bucket, not in Salesforce: owners upload from a signed link, the agent approves, and the same set goes to the website and the portal feeds. Until a property has photos, it gets a drawn facade.

[SCREENSHOT: website home page]
[SCREENSHOT: property page with Meet me]

## How it fits together

[IMAGE: docs/architecture.png]

Salesforce holds the business: properties, deals, leads, calendar, checklists. AWS does the three things Starter can't: a public website, custom logic, and scheduled jobs. Everything is deployed from VS Code and kept in one GitHub repo.

## What it costs

For a 5-agent agency (my estimate, check current prices):

| | per month |
|---|---|
| Salesforce Starter, 5 users × €25 | €125 |
| AWS (Lambda, CloudFront, S3, logs) | ~€0–2, inside the free tier |
| Stripe fees | a % per sale, only when you sell |
| Domain | ~€2 |

**About €130 a month** for CRM, website, portal sync and online payments (plus Stripe's fee per sale). Portal subscriptions (Idealista, Imovirtual…) are extra, as they are for every agency. Pro Suite would be €500 for the same five people.

## Where it stops

Starter fits a small agency today. Know the limits:

- **Field budget.** 25 fields per object means saying no to nice-to-haves. Adding the onboarding checklist meant deleting another field first, and a deleted field keeps counting until you erase it in Setup.
- **No property object.** Product (type) + Asset (property) works, and the portal ads are child Assets of the property. But property and ads share Asset's 25 fields: the build uses all 25, so condition, gross area and an English description didn't make it. An agency with hundreds of listings and photo galleries will outgrow it.
- **Integrations live outside.** You'll need someone comfortable with a bit of cloud code, or a no-code tool like Make or n8n.
- **Portal access is a business problem, not a technical one.**
- **Pay Now isn't available everywhere.** In Portugal the store can't be used yet, so payments go through Stripe.
- **No sandbox.** You change the live org, so keep everything in source control (this repo is exactly that).

When you hit those walls, Pro Suite is the next step.

## Try it yourself

The repo has the Salesforce metadata, demo data (fictional, all of it), the Lambda, the website, the brand kit, the architecture diagram and a step-by-step install guide: **https://github.com/michaelboechatc/hewbucOpenRealEstate**


Next in the series: **[02: industry]**. Which business should I build next? Tell me in the comments.

#Salesforce #StarterSuite #RealEstate #SmallBusiness #CRM #Portugal #AWS
