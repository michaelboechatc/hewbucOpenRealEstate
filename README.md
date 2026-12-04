# hewbucOpenRealEstate

**An open real estate agency kit for Salesforce Starter Suite.** A working setup for a small Portuguese real estate agency on **Salesforce Starter Suite**, built from VS Code. It's the companion repo for a LinkedIn article series on running small businesses on Starter.

The demo agency is fictional: *Casa Douro Imóveis*, Porto. All people, emails and phone numbers in the data are made up.

## What's inside

| Area | What you get |
|---|---|
| **Properties** | Standard Asset object (Account = owner, Product = generic type like "T2 Apartment"): price, area, energy rating, address, 10 key-feature checkboxes, onboarding checklist, which portals to publish on |
| **Portal readiness** | A formula lists what's missing before an ad can go live (energy certificate, price, area, 6+ photos, mediation contract…). A validation rule blocks publishing until it's empty |
| **Deals** | Purchase and rental deals linked to a property. Commission, 23% VAT and the tenant effort rate are calculated |
| **Verification checklist** | Screen flow with Portuguese checks: tenant (NIF, payslips, IRS, guarantor, deposit, lease registered at Finanças…) and buyer/property (AML/KYC, Caderneta Predial, Certidão Permanente, Licença de Utilização, IMT, CPCV…). Deals can't be signed until it's 100% |
| **Guided stages** | Path with guidance per stage: New Enquiry → Viewing → Offer / Application → Verification → Negotiation → Contract Signed → Closed |
| **Automation** | Signing a deal reserves the property, closing it marks it Sold / Rented, editing a property re-queues its portal ads |
| **Portal publications** | Child Assets of the property, one per portal (Idealista, Imovirtual, Casa SAPO, SUPERCASA, Website), with status, URL, portal advert ID and sync flags |
| **Listing API** (`integrations/listing-api`) | AWS Lambda: portal sync every 15 min, XML feeds, lead intake, portal webhooks, and a **"Meet me"** button that books a call in Salesforce |
| **Agency website** (`site/`) | Branded static site on CloudFront + S3 (PT-PT): listings with filters, property pages with Meet me, services with **Pagar agora** buttons (Stripe or Pay Now payment links). Public fields only |
| **Property photos** (`/photos/*`, `scripts/photos`) | Owners upload from the phone with a signed link (resized, GPS removed in the browser); the agent approves; photos go to the website, the XML feeds and Imovirtual. Private S3 bucket behind the same CloudFront; ticks the "6 photos" onboarding item |
| **Brand kit** (`brand/`) | Logo, mark, colours, type and tone of voice for the demo agency |
| **Demo data** (`series/01-real-estate/data`) | 10 accounts, 14 contacts, 9 properties, 6 agency services with prices, 20 leads, 8 deals, 7 portal ads |

![Architecture](docs/architecture.png)

See [docs/architecture.md](docs/architecture.md), the [data model](docs/data-model.md) and the [cost estimate](docs/costs.md) (≈ €130/month for 5 agents).

## Starter Suite limits this kit works around

These were checked in a real Starter trial (October 2026). Your org may differ.

- **API access works.** REST and Metadata API are available (15,000 calls/day), so you can deploy from VS Code.
- **25 custom fields per object** and only one custom object (used by Knowledge). Property types use Product; properties and their portal ads share Asset (all 25 fields used).
- **No Connected Apps**, but External Client Apps work. The Lambda logs in through one.
- **No custom code (Apex)** in practice. Integrations run outside Salesforce.
- **Commerce = "Pay Now" store** (payment links), not a browsable catalogue, and not available in every country. A Portugal org showed "Commerce Stores are currently not available in your country or region", so the demo uses Stripe Payment Links.

## Implementation guide

- **[docs/setup/README.md](docs/setup/README.md):** step by step, from an empty trial to CRM, listing API, website, Stripe payments and Imovirtual.
- **[docs/setup/KEYS.md](docs/setup/KEYS.md):** every key and secret, where it comes from, where it's stored and how to rotate it.
- **[docs/setup/URLS.md](docs/setup/URLS.md):** API endpoints, URLs to register with OLX and Stripe, consoles and vendor documentation.

The short version is below.

## Install

You need: Salesforce CLI (`sf`), Node.js 20+, a Starter Suite org (a trial works), and for the API, an AWS account and the AWS CLI.

```sh
# 1. Log in to your org
sf org login web --alias starter-demo

# 2. Create the login key pair and set your contact email (once)
CONTACT_EMAIL=you@example.com ./scripts/setup/configure-login.sh

# 3. Deploy everything (no Apex, so no tests run)
sf project deploy start -o starter-demo -d force-app

# 4. Give yourself access
sf org assign permset -o starter-demo -n Real_Estate_Agent -n Listing_API_Integration

# 4b. Activate the flows (production orgs, trials included, deploy them inactive)
node scripts/setup/activate-flows.mjs --org starter-demo

# 5. Load the demo data (safe to re-run)
node scripts/seed/seed.mjs --org starter-demo
```

> ⚠️ Deploying replaces the Opportunity stages and Lead Sources with the real estate ones. Use a fresh trial, not an org with real data.

Then, in Setup → External Client App Manager → **Casa Douro Listing API**:
1. **Policies**: set permitted users to "Admin approved users are pre-authorized" and add the permission set *Listing API Integration*.
2. **Settings** → OAuth Settings → copy the **Consumer Key** (you'll need it for the API).

### Listing API (optional)

See [`integrations/listing-api/README.md`](integrations/listing-api/README.md). In short:

```sh
cd integrations/listing-api
SF_USERNAME=<your salesforce username> ./deploy.sh
./set-secret.sh sf-client-id     # paste the Consumer Key (hidden input)
```

### Website (optional)

Deploy the listing API first (the site reads its URL), then:

```sh
SF_ORG=starter-demo ./site/deploy.sh
```

Payment links aren't in the demo CSVs (they belong to your own Stripe account), so the buttons read "Pedir este serviço" until you add yours.

It exports the public listings and services from Salesforce, uploads the site and prints its `https://…cloudfront.net` address. To sell a service online, create a payment link (Stripe Payment Links, or Salesforce Pay Now where available) and paste it into that service's **Display URL** field. For Stripe, set the link's after-payment redirect to `https://<your site>/servicos.html?pago=1` to show a thank-you message; the button switches from "Pedir este serviço" to "Pagar agora" on the next deploy (or immediately, once the live API is connected).

## Repo layout

```
force-app/                    Salesforce metadata (fields, flows, path, layouts, validation rules, permission sets, External Client App)
scripts/build/                generate_metadata.py: one Python file that generates all the metadata above
scripts/seed/                 seed.mjs (load demo data), reset.mjs (delete it)
scripts/setup/                configure-login.sh, activate-flows.mjs
scripts/photos/               photos.mjs (upload links, approve, remove)
scripts/test/                 regression.mjs (end-to-end checks: org, API, AWS, website)
integrations/listing-api/     AWS Lambda (Node.js, no dependencies) + CloudFormation template
site/                         Agency website (static HTML/CSS/JS), build + deploy scripts, CloudFormation
brand/                        Logo, mark, brand guide
docs/                         Architecture and data model diagrams, cost estimate, setup guides
series/                       LinkedIn articles, setup checklists, demo CSVs, screenshots
```

To change fields, picklists, the checklist or the stage guidance, edit `scripts/build/generate_metadata.py` and run:

```sh
python3 scripts/build/generate_metadata.py force-app/main/default
```

## Not included / your homework

- **Portal contracts.** Imovirtual has an official partner API (OLX Group) but needs partner approval. Idealista, Casa SAPO and SUPERCASA work through feeds or partner agreements. Publishing code for Imovirtual runs in dry-run mode until you add credentials.
- **Legal review.** The checklists reflect common practice in Portugal (AML Law 83/2017, Lei 15/2013 on mediation, energy certificates). They're a starting point, not legal advice.

## Secrets and safety

- No keys or passwords are in this repo. The login key pair is created on your machine (`~/.config/casa-douro-listing-api`, never committed), and every API key and token lives in AWS SSM Parameter Store: see [docs/setup/KEYS.md](docs/setup/KEYS.md).
- The demo data is fictional. Don't load real client data into a trial you share.
- `scripts/test/regression.mjs` checks the public endpoints never expose owners, addresses, commissions or IDs, and that the photo buckets refuse direct access.

## License

MIT. Use it, change it, sell it to your clients. A mention in your own post is appreciated.
