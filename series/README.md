# Salesforce Starter Suite for SMBs — LinkedIn Series

Companion workspace for a LinkedIn article series showing how different small businesses can run on Salesforce Starter Suite.

Starter Suite turned out to have API access (tested October 2026), so the demo org is deployed from VS Code: see the repo [README](../README.md). This folder holds the articles, demo data (CSVs loaded by `scripts/seed/seed.mjs`), email templates and a manual setup checklist for anyone who prefers clicking.

## Series plan

| #  | Industry               | Demo company           | Status   | Publish date |
|----|------------------------|------------------------|----------|--------------|
| 00 | Overview / why Starter | —                      | Draft    | TBD          |
| 01 | Real estate agency     | Casa Douro Imóveis     | v1 ready for review | 2026-10-30 |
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
│   ├── article.md          # LinkedIn article, with [SCREENSHOT: …] placeholders
│   ├── setup-checklist.md  # build + screenshot checklist (setup steps: docs/setup/)
│   ├── data/               # CSVs, numbered in import order
│   ├── templates/          # email templates (HTML)
│   └── screenshots/        # captured during setup
└── shared/
    └── import-guide.md     # Data Import Wizard steps and field mappings
```
