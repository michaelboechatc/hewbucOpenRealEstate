# Casa Douro Imóveis: build and screenshot checklist

How to set it up: [docs/setup/README.md](../../docs/setup/README.md).
This list is for the article: run the build, check each result and capture the screenshots.

📸 = screenshot for the article. Save it to `screenshots/` at full resolution (1440 px wide or more), named with its number, e.g. `03-deal-path.png`.

## Build (time each step for the article)

- [ ] Salesforce: deploy `force-app`, assign permission sets, seed data. Time: ____ min
- [ ] Listing API on AWS deployed, Consumer Key saved, `/public/listings` returns JSON. Time: ____ min
- [ ] Website deployed. Time: ____ min
- [ ] Stripe: 6 products + 6 payment links, links on the services' *Display URL*. Time: ____ min
- [ ] Imovirtual: OLX app created (approval pending / approved / connected)

## Salesforce screenshots

| # | Screen | What to show |
|---|---|---|
| 01 | Property (Assets) | *Missing for Portals* filled in on a property that isn't ready (e.g. `CD-2026-031`: energy rating, onboarding 7 open) and the Key Features checkboxes |
| 01b | Onboarding Checklist | The screen flow on `CD-2026-031` (sale: 7 of 12 items open) |
| 02 | Property, ready | Same section empty, Status *Published*, Child Assets related list = portal publications with URL / status |
| 02b | Property types | Products list: T1 Apartment, T2 House… (Family *Property*) |
| 02c | Object Manager → Asset → Fields & Relationships | The 25 custom fields ("25 of 25") for the W1 field-budget post. Erase old deleted fields first |
| 02d | Property related lists | Child Assets (portal ads), Deals and Interested Leads on one property. W1 uses a GIF frame for now (`../02-data-model/property-related.png`) |
| 03 | Deal with Path | Stage path + guidance panel, Deal Type, commission + VAT fields |
| 04 | Verification Checklist | The screen flow open on a rental deal (tenant checks) |
| 05 | Validation in action | Trying to move a deal to *Contract Signed* with the checklist incomplete (error message) |
| 06 | Leads list | Lead Source column: Idealista, Imovirtual, Website… |
| 07 | Meet me result | The Event in the agent's calendar + the Lead with *Property of Interest* |

## Website and payments

| # | Screen | What to show |
|---|---|---|
| 10 | Home page ✅ captured | Hero + featured listings (light mode) |
| 11 | Property page ✅ captured | Energy badge, details, **Meet me** button |
| 12 | Services page ✅ captured | "Pagar agora" buttons |
| 13 | Stripe checkout | Test mode, MB WAY / Multibanco visible (blur nothing personal: use fake data) |
| 14 | Back on site | "Pagamento recebido, obrigado." |

## Integration

| # | Screen | What to show |
|---|---|---|
| 20 | Architecture | `docs/architecture.png` (already made) |
| 21 | Sync plan | Terminal: `curl … /sync/plan` output, or the Lambda log of one sync run |
| 22 | Imovirtual | OLX app page (status) or, once live, the `[qatest-mercury]` test ad |

## Before the Salesforce screenshots

- [ ] Org clean-up from the move to Asset: delete and erase the 23 old property fields on Product, and erase `Lead.Property_of_Interest_del` / `Opportunity.Property_del` (list in `../README.md`, launch checklist)

## Clean up after screenshots

- [ ] Delete test leads and events you created (e.g. "Teste Meet Me")
- [ ] Deactivate Imovirtual test ads (OLX rule: at most 5 active)
- [ ] Refund or ignore Stripe test payments (sandbox, nothing is charged)

## Findings log

Anything surprising (limits, workarounds, nice touches) is good material for "Where it stops":

- Pay Now store: "Commerce Stores are currently not available in your country or region" (Portugal org)
- Lead.MobilePhone has no field access in Starter: use Phone
- Connected Apps blocked; External Client Apps work
- Asset.Description is a long text field, so it can't be used in a query filter: the portal's advert id goes in Serial Number instead
- Properties moved from Product to Asset (Product = generic type). Property and its portal ads share Asset's 25 custom fields: all 25 used
- Flows can't be deleted through a metadata deploy ("insufficient access rights on cross-reference id"): delete them in Setup → Flows
- Flows deploy **inactive** in production orgs (trials included), even with `<status>Active</status>`: activate them after each deploy (`scripts/setup/activate-flows.mjs`)
- Deleted custom fields still count against the 25-field limit until erased (Object Manager → Fields & Relationships → Deleted Fields → Erase)
- OLX sends the Imovirtual login back to the website address, not the registered callback: a CloudFront Function on the site redirects `/oauth/*` to the API
-
