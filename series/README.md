# Salesforce Starter Suite for SMBs — LinkedIn Series

Companion workspace for a LinkedIn article series showing how different small businesses can run on Salesforce Starter Suite.

Starter Suite has no API access and no sandbox, so nothing here is deployed with the CLI. This folder holds what you need to **rebuild a demo org by hand** in ~30 minutes: import-ready CSVs, a click-by-click setup checklist, email templates and the article drafts.

## Series plan

| #  | Industry               | Demo company           | Status   | Publish date |
|----|------------------------|------------------------|----------|--------------|
| 00 | Overview / why Starter | —                      | Draft    | TBD          |
| 01 | Real estate agency     | Casa Douro Imóveis     | Draft    | TBD (Friday) |
| 02 | Private clinic         | TBD                    | Idea     | TBD          |
| 03 | Marketing agency       | TBD                    | Idea     | TBD          |
| 04 | B2B distributor        | TBD                    | Idea     | TBD          |
| 05 | Training / courses     | TBD                    | Idea     | TBD          |

Each article follows the same shape:

1. **The business** — who they are, what hurts today (spreadsheets, WhatsApp, lost leads)
2. **The setup** — what we configured in Starter, with screenshots
3. **A day in the life** — one lead from first contact to closed deal
4. **Where it stops** — honest limits, and when to move to Pro Suite

## Folder layout

```
series/
├── README.md               # this file
├── 00-overview/            # series intro article
├── 01-real-estate/
│   ├── article.md          # draft with [SCREENSHOT: …] placeholders
│   ├── setup-checklist.md  # manual UI steps, in order
│   ├── data/               # CSVs, numbered in import order
│   ├── templates/          # email templates (HTML)
│   └── screenshots/        # captured during setup
└── shared/
    └── import-guide.md     # Data Import Wizard steps and field mappings
```

## Trial org notes

| Item            | Value |
|-----------------|-------|
| Signup URL      | https://www.salesforce.com/eu/small-business/starter/ |
| Login username  | (fill in once created) |
| Trial created   | |
| Trial expires   | (30 days after creation) |

Tips if signup fails with "Oops! Something went wrong": incognito window, fresh `+alias` email, phone with `+351`, ad blockers off, try the US signup page.

## Quick API check (run once the trial exists)

```sh
sf org login web --alias starter-demo
sf project retrieve start --metadata CustomObject --target-org starter-demo
```

`API_DISABLED_FOR_ORG` confirms no API. Record the result here — it's a good fact for the "Where it stops" sections.
