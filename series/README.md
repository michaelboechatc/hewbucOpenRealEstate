# Salesforce Starter Suite for SMBs: LinkedIn series

Companion workspace for a weekly LinkedIn series: a complete CRM for a small real estate agency (*Casa Douro Imóveis*, Porto, fictional) on **Salesforce Starter Suite**, the cheapest plan.

Starter turned out to have API access (tested October 2026), so the demo org is deployed from VS Code: see the repo [README](../README.md). This folder holds the articles, the follow-up posts, the demo data (CSVs loaded by `scripts/seed/seed.mjs`), email templates and the screenshot checklist.

> The repo went public on 4 Dec 2026 with the launch article. The earlier articles were written before that, so they don't link to it.

## Series plan

Main article every Friday; a short follow-up post every Tuesday.

| Date | Week | Kind | Topic | Folder / file | Status |
|---|---|---|---|---|---|
| Fri 30 Oct | Intro | Article | Architecture, tour, costs, how far it scales | `00-intro/article.md` | Published |
| Tue 3 Nov | Intro | Post | What Starter really includes (API, 15k calls/day) | `00-intro/followup-2026-11-03.md` | Draft |
| Fri 6 Nov | W1 | Article | Data model: Asset = property, Product = types and services, ads as child Assets, 25 fields | `02-data-model/article.md` | Draft |
| Tue 10 Nov | W1 | Post | The 25-field limit: how the budget was spent | `02-data-model/followup-2026-11-10.md` | Draft |
| Fri 13 Nov | W2 | Article | Process: enquiry to signed deal, Path, checklists, flows instead of Apex | `03-process/article.md`. Full text on the blog (https://mrhewbuc.com/blog/salesforce-starter-sales-process-without-code/, published 13 Nov); LinkedIn = summary + GIF + cost image, linking to it | Blog live; LinkedIn draft |
| Tue 17 Nov | W2 | Post | No Apex, still automated | `03-process/followup-2026-11-17.md` | Draft |
| Fri 20 Nov | W3 | Article | Integrations: listing API, External Client App, portal sync, Meet me | `04-integrations/article.md`. Full text on the blog draft `salesforce-starter-integrations-portals-website` (preview built 19 Nov, not published); LinkedIn short post `04-integrations/linkedin-post.md` | Blog draft ready; LinkedIn draft |
| Tue 24 Nov | W3 | Post | External Client Apps vs Connected Apps | — | Idea |
| Fri 27 Nov | W4 | Article | Website and payments for about €2 a month: CloudFront site live from Salesforce, Stripe Payment Links on Product Display URL | `05-website-payments/article.md`. Full text on the blog draft `salesforce-starter-website-payments-stripe`; LinkedIn short post `05-website-payments/linkedin-post.md` | Blog draft; LinkedIn draft |
| Tue 1 Dec | W4 | Post | Teaser: the repo goes public Friday | — | Idea |
| Fri 4 Dec | W5 | Article | Launch: deploy it yourself. **Repo public, links allowed** | `06-launch/article.md`. Full text on the blog draft `salesforce-starter-real-estate-kit-github`; LinkedIn short post `06-launch/linkedin-post.md` | Blog draft; LinkedIn draft |

## Folder layout

```
series/
├── README.md                  # this file: plan + launch checklist
├── 00-intro/                  # published intro: article, architecture, costs, cover, tour GIF, Tuesday post
├── 00-overview/               # superseded first idea (industry-by-industry series); kept for reference
├── 01-real-estate/            # the kit itself: demo data, email templates, screenshots, screenshot checklist,
│   │                          #   and the long-form v1 article (source for the 4 Dec launch article)
│   ├── data/                  # CSVs, numbered in load order (seed.mjs reads them from here)
│   ├── templates/
│   ├── screenshots/
│   └── setup-checklist.md
├── 02-data-model/             # W1: article, plan, diagram (svg + png), screenshots, Tuesday post
└── shared/
    └── import-guide.md        # manual import with the Data Import Wizard
```

Folders are numbered in publishing order; `01-real-estate` keeps its number because `scripts/seed/seed.mjs` reads `01-real-estate/data`. Next folders: `03-process`, `04-integrations`, `05-website-payments`, `06-launch`.

## Launch checklist (repo public on Fri 4 Dec)

Status as of 2 Nov.

**Repo content**
- [x] Secret scan of the working tree and the full git history: no keys, tokens, org IDs or private certificates. Only the author's name and email in commit metadata, the demo CloudFront address in `docs/setup/URLS.md`, and (in history only) six Stripe *test-mode* payment links from an old site snapshot
- [x] Site snapshot `site/public/data/services.json` no longer carries the author's Stripe test links (rebuilt from Salesforce on every deploy anyway)
- [x] Generator (`scripts/build/generate_metadata.py`) reproduces `force-app` exactly
- [x] Import guide matches the current CSVs and the Asset model
- [x] Remove the leftover template files `scripts/apex/hello.apex` and `scripts/soql/account.soql` (a no-Apex kit shouldn't ship an Apex sample)
- [ ] Decide on `.vscode/settings.json` (uncommitted red status-bar colours: personal, probably don't commit)
- [ ] Decide on `series/01-real-estate/article.md` header (private repo note + demo URL) before it goes public
- [ ] Commit the uncommitted work (intro assets, W1 folder, these docs)
- [ ] Test the README install on a fresh trial, timing each step (also fills the times in `01-real-estate/setup-checklist.md`)
- [ ] Run the full regression test (`node scripts/test/regression.mjs`) against the demo org and AWS
- [ ] Make the repo public, pin it on GitHub, add it to LinkedIn Featured
- [ ] Add the repo link to every earlier article (edit on LinkedIn)
- [ ] Tell amplifiers on 1 Dec

**Demo org clean-up (Setup, by hand)**
- [ ] Product still has 23 old property fields from before the move to Asset (Address, Bathrooms, Commission %, Condition, Description EN, Energy Certificate No, Energy Rating, Features, Floor, Gross Area, Listing Status, Listing Type, Mediation Contract No, Mediation Expiry, Missing for Portals, Net Area, Onboarding Checks, Owner, Photos Count, Portals, Price, Usage Licence, Zone). Delete them (the Missing for Portals formula first, since it references the others), then erase them in Deleted Fields. Not blocking: Product only needs 2 of its 25
- [ ] Erase the two deleted lookups still counting: `Lead.Property_of_Interest_del` and `Opportunity.Property_del` (the old Product lookups)

**Article assets still to capture** (see `01-real-estate/setup-checklist.md`)
- [ ] Salesforce screenshots 01–07 at 1440 px+ (W1 uses frames from the intro GIF for now)
- [ ] Stripe checkout and thank-you page (13, 14), sync plan (21), Imovirtual status (22)

## Article shape

Each article: a hook from something real (a surprise, a mistake), one picture, the reasoning behind the choices, honest limits ("Where it stops"), and next week's topic. About 1,500 words. No repo link until 4 Dec.
