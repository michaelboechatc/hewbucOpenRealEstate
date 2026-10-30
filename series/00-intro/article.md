# I built a real estate CRM on Salesforce's cheapest plan. First, the architecture.

> Series intro, published Fri 30 Oct 2026. Target ~900 words. Architecture first, then a quick tour, costs and the numbers a small business should care about.
> NO repo link in this article: the repo stays private until the launch article on 4 Dec.

![Casa Douro tour](intro-tour.gif)

*Website listing → "Meet me" booking → services → the same property in Salesforce with its 5 published portal ads and the new lead → the lead's booked call → the deal with Path, commission and VAT.*

Most small businesses I meet run sales on spreadsheets, inboxes and WhatsApp. When they hear "Salesforce", they picture a two-year project and an enterprise budget.

So I tried the opposite: a complete CRM for a small real estate agency, Casa Douro Imóveis in Porto (fictional), on **Salesforce Starter Suite**, the cheapest plan. Properties, deals, viewings, portal publishing, a public website and online payments.

Over the next five Fridays I'll go through it piece by piece. This first post is the view from above: how it's built, what it does, what it costs and how far it scales.

## The architecture in one picture

[IMAGE: docs/architecture.png]

Five pieces, each doing one job:

| Piece | Job | Why it's there |
|---|---|---|
| **Salesforce Starter** | The agents' daily tool and the single source of truth: properties, owners, leads, deals, viewings, services and prices | Point-and-click, no code, and it has a proper API |
| **AWS Lambda** (one small Node.js function) | The integration layer: publishes ads to the portals, serves the website's live data, books viewings | Starter can't run custom code, so the clever bits live next to it |
| **CloudFront + S3** | The public website | Starter has no website builder for listings; a static site is fast and nearly free |
| **EventBridge** | Runs the portal sync every 15 minutes | Only changed or pending ads are sent |
| **Stripe Payment Links** | Checkout for the agency's paid services | Salesforce's own Pay Now isn't available in Portugal yet |

Three design rules held it together:

1. **Salesforce owns the data.** The website, the portals and the payment links all read from it. Changing a price or an ad is a Salesforce edit, never a website change.
2. **Code lives outside Salesforce.** Starter allows no custom code in practice, so anything clever runs in the Lambda, which talks to Salesforce through the API with its own secure login (an External Client App).
3. **Everything is source.** The Salesforce configuration, the cloud resources and the website are files in one repository. A fresh trial org rebuilds from the command line in minutes, without clicking through Setup.

The biggest surprise came before the build: I expected "no API" on the cheapest plan. My trial accepted REST and Metadata API calls, 15,000 a day. That one fact made the whole architecture possible.

## A quick tour

What the agency gets, end to end:

- **Properties that know when they're ready.** An onboarding checklist (owner ID, energy certificate, photos, price) has to be complete before a property can go to the portals.
- **Deals that do the maths.** Commission and VAT are calculated on the deal; for rentals, the tenant's effort rate is shown so the agent sees the risk straight away.
- **Stages that guide the agent.** Each deal stage tells the agent what to do next.
- **Portal publishing.** Mark a property as ready and its ads are created, updated or removed on the portals within 15 minutes, with the status and link written back to Salesforce.
- **"Meet me" on the website.** A visitor picks a time slot, the viewing lands in the agent's calendar, the lead is created and linked to the property, and the visitor gets a calendar invite.
- **Paid services.** Valuation, photos, energy certificate and more are products in Salesforce with a price and a payment link; buyers pay by card, MB WAY or Multibanco.

## What it costs to run

For a 5-agent agency (about 150 active listings, 5,000 website visits and 20 paid services a month):

| Item | Per month |
|---|---|
| Salesforce Starter, 5 users | ≈ €125 |
| AWS (Lambda, CloudFront, S3, schedule, secrets, logs) | ≈ €0–2, mostly inside the free tier |
| Stripe | pay-as-you-go card fees, only when you sell |
| Domain | ≈ €2 (€15–25 a year) |
| **Total fixed cost** | **≈ €130** |

The same team on Pro Suite would start around €500 a month. The difference pays for a lot of patience with the limits below.

## How far it scales

The question small businesses rarely ask, and should: where does it stop?

- **Volume isn't the problem.** The demo org has about 10 GB of data storage. At a couple of kilobytes per record, that's millions of properties, leads and deals, far beyond a small agency.
- **API headroom is large.** A sync every 15 minutes is 96 runs a day; together with the website and bookings it uses a small slice of the 15,000 daily calls.
- **The website scales for free.** CloudFront's free tier covers 1 TB and 10 million requests a month, far more than any small agency's traffic.
- **The real ceilings are design limits:**
  - 25 custom fields per object, which forces hard choices about what to track.
  - One custom object, so there's no dedicated "Property" object; the build reuses standard ones.
  - No custom code inside Salesforce and no sandbox, so integrations live outside and source control is your safety net.
  - Pay Now isn't available in every country.

In practice it fits a team of a handful of agents with a few hundred listings. An agency with photo galleries, hundreds of agents or complex approvals will outgrow it, and that's when Pro Suite earns its price.

## The numbers that matter for a small business

If you're weighing a CRM like this, look at:

- **Cost per user per month:** about €26 all-in here, infrastructure included.
- **Cost per active listing:** under €1 a month at 150 listings.
- **Time from enquiry to booked viewing:** minutes, because the visitor books into the agent's calendar directly.
- **Time to publish:** a listing reaches the portals within 15 minutes of being marked ready.
- **Rebuild time:** how long it takes to get a working copy from scratch; here, minutes from source.
- **Exit cost:** the data stays in Salesforce and the code is plain files, so nothing is locked in a one-off tool.

## What's next

Every Friday for five weeks:

1. **6 Nov:** the data model on Starter: fitting a real estate business into standard objects and 25 fields.
2. **13 Nov:** the process, from enquiry to signed deal, automated without code.
3. **20 Nov:** integrations: portals and "Meet me".
4. **27 Nov:** the website and payments for about €0 a month.
5. **4 Dec:** launch: the full repository goes public, with a guide to deploy it yourself.

If you run a small business on spreadsheets, or you advise one, follow along. And tell me in the comments which part you'd want me to go deeper on.

#Salesforce #StarterSuite #SmallBusiness #CRM #RealEstate #AWS #Architecture

---

## GIF shot list (recorded 30 Oct as intro-tour.gif; Stripe checkout and the architecture closing frame were left out)

30–40 s, 1280×720, no personal data (demo data is fictional).

1. Website home (CloudFront): listings grid, open one property (3 s).
2. "Meet me": pick a slot, submit, confirmation with calendar invite (5 s).
3. Services page: "Pagar agora" opens the Stripe test checkout (3 s).
4. Salesforce: the same property record, onboarding checklist complete, portal ads as child records with status Published and link (6 s).
5. Salesforce: the new lead linked to the property and the viewing in the agent's calendar (5 s).
6. Salesforce: a deal moving one stage on the Path, commission and VAT shown (5 s).
7. Closing frame: the architecture diagram (3 s).

## Facts to double-check before publishing

- Starter price per user in your market (≈ €25 used here) and the Pro Suite comparison.
- Data storage of a paid Starter org (the 10 GB figure is from the trial org).
- Stripe's current card rates for Portugal (card, MB WAY, Multibanco).
