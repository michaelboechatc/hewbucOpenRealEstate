---
title: "A website and online payments for a Salesforce Starter agency, for about €2 a month"
description: "How a real estate agency on Salesforce Starter gets a branded website with live listings and pay-online services, when the plan has no public website for listings and Pay Now isn't available in Portugal."
date: "2026-11-27"
author: "Michael Boechat Cunha"
labels:
  - "starter-suite"
  - "architecture"
  - "payments"
---

![The Casa Douro services page: six owner services with their prices and a Pagar agora button on each](https://media.mrhewbuc.com/blog/salesforce-starter-website-payments-stripe/515caeed19d93045a77fb77c92d84b40-services-page.png "Six services, priced in Salesforce, paid online.")

Salesforce Starter includes Commerce. One store type, **Pay Now**: payment links you can send or put on a page. Exactly what a small agency needs to sell a valuation report or an energy certificate online. I created the store in my Portuguese demo org, and Salesforce answered:

> Commerce Stores are currently not available in your country or region.

Not in Portugal. Not yet.

So this week is about the two things a small agency wants on the outside, and how to get them on the cheapest Salesforce plan anyway: **a website that shows the listings, and a way for owners to pay for services online.** Together they cost about €2 a month, plus a card fee when something sells.

[Last Friday was the integration](/blog/salesforce-starter-integrations-portals-website/): one small service between Salesforce and the portals. The website and the payments use that same service, and one rule from the start of the series: **Salesforce owns the data, everything else reads it.**

## What the website is

Casa Douro Imóveis is fictional, but the website is real and live. In Portuguese, in the agency's brand, with four kinds of page:

| Page         | What it shows                                          | Where the content comes from          |
| ------------ | ------------------------------------------------------ | ------------------------------------- |
| Home         | Featured listings, the agency, "Meet me"               | Salesforce: published properties      |
| Buy / Rent   | All live listings, filtered by zone and typology       | Salesforce: published properties      |
| Property     | Price, area, energy class, features, photos, "Meet me" | Salesforce + the approved photos      |
| Sell with us | Six owner services, each with a price and a pay button | Salesforce: products and their prices |

Nobody edits the website. An agent publishes a property in Salesforce and it's on the site. An agent changes a price in Salesforce and the site shows the new one. The website has no admin screen, no login and no database of its own.

## What leaves Salesforce, and what never does

A public website reading a CRM is only safe if the line is drawn in one place. The service exposes two public endpoints, one for listings and one for services, and each builds its answer from a fixed list of fields:

| Leaves Salesforce                     | Never leaves Salesforce                |
| ------------------------------------- | -------------------------------------- |
| Reference, title, sale or rent, price | Owner's name, phone, email             |
| Typology, net area, bathrooms, floor  | The street address                     |
| Zone (Matosinhos, Maia, Boavista…)    | Commission, mediation contract         |
| Energy class, features, description   | Record IDs, internal notes, deal stage |
| Approved photos                       | Unreviewed uploads                     |

Only properties that are _Published_ or _Reserved_, with _Website_ ticked, are listed; reserved ones drop off the home page. The portal ads from last week follow the same rule: the area, never the street.

## Live, with a fallback

Every page asks the service for fresh data and waits at most two and a half seconds. If the service is slow or down, the page uses a snapshot instead: a copy of the same public data, exported from Salesforce each time the site is deployed.

A visitor never sees an empty page because an API call failed. At worst they see the listings as they were at the last deploy.

## Hosting for €0

The site is a handful of static files: five pages, one script, one stylesheet. No server, no WordPress, nothing to patch.

- **Private storage, one door.** The files sit in a private S3 bucket. Only the CDN (CloudFront) can read it; nobody can reach the bucket directly.
- **HTTPS and security headers** on every response, from AWS's managed policy.
- **Europe and North America edges only.** The cheapest CloudFront price class; the visitors are in Portugal.
- **Sensible caching.** Pages and images an hour, the data snapshot five minutes, the config file never.
- **One command to deploy.** It exports the public data from Salesforce, uploads the site and clears the cache.

At this volume (about 5,000 visits a month) all of it sits inside AWS's always-free tier. The photos add about five cents. A domain of your own adds €15 to €25 a year.

## Payments: Salesforce keeps the offer, Stripe takes the money

With Pay Now unavailable, checkout moved to **Stripe Payment Links**. A payment link is a hosted checkout page for one product at one price: no code, no shopping cart, no card data anywhere near the agency's systems.

The part that matters is where the link lives. Each service is a **Product in Salesforce**, with its price in the price book and its payment link in the standard _Display URL_ field. No new field: Product has 25 custom fields on Starter, and this uses none of them.

| Service                            | Price | Paid by               |
| ---------------------------------- | ----- | --------------------- |
| Valuation report                   | €150  | Card, MB WAY and more |
| Professional photos + virtual tour | €290  | Card, MB WAY and more |
| Energy certificate, arranged       | €180  | Card, MB WAY and more |
| Home staging consultation          | €350  | Card, MB WAY and more |
| Deep clean before sale             | €220  | Card, MB WAY and more |
| Premium portal boost, 30 days      | €99   | Card, MB WAY and more |

The website reads the service, the price and the link from Salesforce, the same way it reads the listings:

- **No link yet?** The button says _Pedir este serviço_ (request this service) and opens "Meet me".
- **Link added?** The button becomes _Pagar agora_ (pay now), straight away.

![The Stripe checkout for the valuation report, in test mode: price, contact details and payment methods including card and MB WAY](https://media.mrhewbuc.com/blog/salesforce-starter-website-payments-stripe/8ce9941916097052d5f396ea38b9cc43-stripe-checkout.png "Stripe's hosted checkout, in test mode.")

On Stripe's side, each link is set up once:

- **Payment methods** for Portugal: cards, MB WAY, Apple Pay and Google Pay, plus others Stripe turns on by itself.
- **Name, address and phone** collected, and an optional **tax ID**, so a buyer can add their NIF.
- **No tax added**: the prices already include VAT.
- **After payment**, the buyer comes back to the site with a thank-you message.

![The Casa Douro services page after payment, with the message Pagamento recebido, obrigado](https://media.mrhewbuc.com/blog/salesforce-starter-website-payments-stripe/2d691a46f9ba997c674c2ae2a50e1241-thank-you.png "Back on the site after paying.")

And if Pay Now does work in your country, paste the Pay Now link in the same field. The website doesn't care where the link points.

## What it costs

![Cost card: the website about €2 a month fixed, Stripe about 1.6% of sales, only when something sells](https://media.mrhewbuc.com/blog/salesforce-starter-website-payments-stripe/890b9eecc6ba7d86e6086b4e1d44c2d9-cost-table.png "Website and payments for a 5-agent agency.")

| Item                             | Per month                                                    |
| -------------------------------- | ------------------------------------------------------------ |
| Hosting, live data, photos, logs | under €1                                                     |
| Domain                           | about €2                                                     |
| Stripe                           | no monthly fee; about 1.5% + €0.25 per European card payment |
| **Fixed**                        | **about €2**                                                 |

At 20 services a month averaging €200, Stripe takes about €65 out of €4,000 of sales. That's a cost of selling, paid only when something sells, not an IT bill. Salesforce Starter itself stays at 5 users × €25.

## What's live and what's waiting

| Part                                              | State, 27 Nov 2026                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------- |
| Website, live listings, property pages, "Meet me" | Live on the demo site                                                     |
| Services page with _Pagar agora_                  | Live; all six services have a payment link                                |
| Stripe checkout                                   | Sandbox (test mode): real flow, no real money                             |
| Stripe branding                                   | Not done yet: the checkout still shows the sandbox name, not the agency's |
| Own domain                                        | Not bought: the demo runs on the CDN's own address                        |

Going live is a Stripe task, not a Salesforce one: activate the account with the business and bank details, create the same links in live mode, paste them over the test ones in Salesforce.

## Where this stops

- **The sale doesn't come back to Salesforce.** Stripe knows who paid for what; Salesforce doesn't, yet. Today the agency reconciles in Stripe's dashboard. The next step is one more webhook on the same service: a payment creates a Task for the agent, or an Opportunity on the owner's Account.
- **A Stripe receipt is not a Portuguese invoice.** Stripe emails a receipt; the legal _fatura_ still comes from the agency's certified invoicing software. Connecting that is its own small project.
- **One link, one price.** Payment links suit fixed-price services. A valuation priced by size, or a staging plan quoted after a visit, still needs a person and a custom link.
- **The listings are drawn in the browser.** Fine for visitors, weaker for search engines. For SEO you'd generate each property page at deploy time; the snapshot that's already built makes that a small step.
- **No search-and-sort at scale.** Filtering 150 listings in the browser is instant. A few thousand would need search on the server.

## What I'd tell a small business

- **Let your CRM own the price list.** If a price lives in two places, one of them is wrong.
- **Draw the public line once, in code, as a list of fields.** Then the website, the portals and anything you add later share it.
- **Don't build a checkout.** A hosted payment link keeps card data, fraud checks and payment methods someone else's problem, for a fee you only pay when you sell.
- **Check what your plan includes in _your_ country.** "Included" on the pricing page and "available in Portugal" are not the same thing.

## Next Friday

**4 Dec: launch.** The whole kit goes public on GitHub: the Salesforce configuration, the integration, the website and the setup guide, with the steps to deploy it on your own Starter trial.

Does your agency, or your client's, take payments online yet, or is it still invoices and bank transfers? I'd like to hear what stopped you.

## Want this for your business?

I help small businesses move from spreadsheets to a working Salesforce Starter setup: the data model, the automation and the integrations, sized to a small team's budget. [Book a call](/#contact) and we'll look at what fits yours.
