---
title: "hewbucOpenRealEstate: the whole real estate kit for Salesforce Starter is on GitHub"
description: "hewbucOpenRealEstate is public: Salesforce metadata, demo data, the listing API, the website and the payments, MIT licensed. What is in the repo, how the 15-minute install works, and where it stops."
date: "2026-12-04"
author: "Michael Boechat Cunha"
labels:
  - "starter-suite"
  - "architecture"
---

![Casa Douro architecture: Salesforce Starter in the middle, a small AWS service, the website, the portals and Stripe around it](https://media.mrhewbuc.com/blog/salesforce-starter-real-estate-kit-github/7cdc87f1324219730c7daeb362085e0f-architecture.png "Everything in this picture is now in one public repo.")

Five weeks ago I said I had built a CRM for a small real estate agency on Salesforce's cheapest plan, and that the code would follow. Since then this series covered the [data model](/blog/salesforce-starter-real-estate-data-model/), the [sales process](/blog/salesforce-starter-sales-process-without-code/), the [portal integration](/blog/salesforce-starter-integrations-portals-website/) and the [website with online payments](/blog/salesforce-starter-website-payments-stripe/).

Today the whole kit is public, as **hewbucOpenRealEstate**:

**https://github.com/michaelboechatc/hewbucOpenRealEstate**

MIT licence. Take it, deploy it, change it, sell it to your own customers. Inside it you'll still meet _Casa Douro Imóveis_ in Porto: that is the demo agency, and it is fictional; so are all the people, emails and phone numbers in the demo data.

## What is in the repo

| Folder                       | What it is                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `force-app`                  | The Salesforce side: fields, flows, path, layouts, validation rules, permission sets and the External Client App. No Apex |
| `series/01-real-estate/data` | Demo data: 10 accounts, 14 contacts, 9 properties, 12 property types, 6 paid services, 20 leads, 8 deals                  |
| `scripts`                    | Login setup, flow activation, the data loader, a metadata generator and a regression test                                 |
| `integrations/listing-api`   | The small AWS service: portal sync every 15 minutes, XML feeds, lead intake, "Meet me" bookings, photo uploads            |
| `site`                       | The agency website: static pages on CloudFront, listings and services read live from Salesforce, Stripe payment buttons   |
| `brand`                      | Logo, colours, type and tone of voice for the demo agency                                                                 |
| `docs`                       | Architecture, data model, costs, and a step-by-step guide with every key, URL and error I hit                             |

The articles of this series are in the repo too, under `series/`, with the diagrams and the screenshots.

## The 15 minutes

The Salesforce part needs a Starter Suite org (a free trial works), the Salesforce CLI and Node.js. Use a **fresh trial**: the deploy replaces the opportunity stages and lead sources with the real estate ones.

```sh
git clone https://github.com/michaelboechatc/hewbucOpenRealEstate.git
cd hewbucOpenRealEstate

# 1. Log in to your org
sf org login web --alias starter-demo

# 2. Create the login key pair for the External Client App
CONTACT_EMAIL=you@example.com ./scripts/setup/configure-login.sh

# 3. Deploy everything (no Apex, so no tests to write)
sf project deploy start -o starter-demo -d force-app

# 4. Give yourself access
sf org assign permset -o starter-demo -n Real_Estate_Agent -n Listing_API_Integration

# 5. Turn the flows on (production orgs, trials included, deploy them off)
node scripts/setup/activate-flows.mjs --org starter-demo

# 6. Load the demo data (safe to re-run)
node scripts/seed/seed.mjs --org starter-demo
```

Then one screen by hand: in Setup, open the External Client App _Casa Douro Listing API_, pre-authorize the _Listing API Integration_ permission set and copy the Consumer Key. That is the only step I couldn't script.

Most of the 15 minutes is reading and logging in. The deploy itself is quick: against my demo org it validates in about 20 seconds. A brand-new trial can be slower, because Salesforce is still installing things in the background; if the deploy sits on "Pending", wait ten minutes and try again.

After that you have an agency CRM: properties that know whether they are ready for the portals, deals with commission and VAT, the checklists that block a signature until the paperwork is done, and the guided stages from first enquiry to closed deal.

## The rest takes about an hour

Everything outside Salesforce is optional, and each part works without the next:

| Part               | Needs                                | Time             |
| ------------------ | ------------------------------------ | ---------------- |
| Listing API on AWS | AWS account and AWS CLI              | 15 min           |
| Website            | The listing API                      | 5 min            |
| Property photos    | The listing API and the website      | 5 min            |
| Online payments    | A Stripe account (test mode is fine) | 20 min           |
| Imovirtual portal  | OLX partner approval                 | 15 min + waiting |

Without Stripe, the services page asks the visitor to book a call instead of paying. Without the OLX approval, the Imovirtual sync runs in dry-run mode and logs what it would have sent.

## Things that will catch you

These cost me time, so they are in the guide, but they deserve a line here:

- **Flows deploy switched off.** A trial is a production org, and production orgs take new flows as inactive. The kit has a script for it; without it, the checklist buttons do nothing.
- **Deleted fields still count.** Starter allows 25 custom fields per object, and a deleted field keeps its place until you erase it in Setup.
- **A full redeploy resets the External Client App policies.** The API then answers "user is not admin approved". Pre-authorize the permission set again.
- **A new Consumer Key takes a few minutes** to start working. The first `invalid_client_id` is usually just that.
- **There is no sandbox on Starter.** Every change goes to the live org. Keeping everything in a repo is what makes that bearable: a broken org rebuilds from Git.

## How I know it works

The repo has a regression test with 40 checks: the org, the API, AWS and the website. It confirms, among other things, that an incomplete property can't be published, that a deal can't be signed with an open checklist, that the website only ever receives public fields, and that a forged photo-upload link is refused.

```sh
SF_ORG=starter-demo node scripts/test/regression.mjs --read-only
```

The read-only run creates nothing. The full run adds five end-to-end checks that create test records and delete them again.

## What it costs

For five agents: **about €126 a month**, nearly all of it the Starter licences (5 × €25). The AWS part stays inside the free tier at this size. Stripe takes its fee per payment, only when something sells. Portal subscriptions are extra, as they are for every agency. The full estimate is in `docs/costs.md`.

## Where it stops

The kit is honest about its limits, and so is this series:

- **25 fields per object.** Property and portal ads share the Asset object, and all 25 fields are used. Condition, gross area and an English description didn't make it.
- **No custom code.** Anything clever runs outside Salesforce, so someone has to be comfortable with a small cloud service, or swap it for a tool like Make or n8n.
- **Portal access is paperwork.** The Imovirtual code is ready; the partner approval is the slow part. Idealista, Casa SAPO and SUPERCASA work through feeds or agreements.
- **Payments don't flow back yet.** Stripe takes the money, but the payment doesn't reach Salesforce, and a Stripe receipt is not a Portuguese invoice.
- **It is a starting point, not a product.** Fictional agency, demo data, my choices. Fork it and make it yours.

When an agency outgrows these, Pro Suite is the next step.

## What next

This was the last article in the Casa Douro series. If you deploy it, tell me how long it really took you, and what broke: the guide gets better with every report.

And tell me which small business I should build on Starter next. A clinic? A gym? A workshop? The most-asked one in the comments is the next series.
