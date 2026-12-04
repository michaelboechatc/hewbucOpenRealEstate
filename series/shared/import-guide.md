# Importing the demo data into Starter Suite

**Recommended:** load everything with the seed script. Starter's API works, and the script resolves every lookup for you:

```sh
node scripts/seed/seed.mjs --org <alias>
```

It's safe to re-run: records are matched on a key (name, email, product code or reference) and skipped if they already exist. To remove the demo data again: `node scripts/seed/reset.mjs --org <alias> --yes` (deletes **all** accounts, contacts, leads, deals, products and assets, so only use it on a demo org).

This guide is the manual alternative, for anyone who prefers clicking. Deploy the metadata first (`force-app`): the custom fields and picklist values must exist before any import.

## The files

All in `series/01-real-estate/data/`, numbered in load order. Headers are Salesforce API names. A `ref:` column holds the *name or key* of a related record, which the seed script turns into an ID.

| File | Object | Rows | Key | Lookups (`ref:` columns) |
|---|---|---|---|---|
| `01-accounts.csv` | Account | 10 | Name | — |
| `02-contacts.csv` | Contact | 14 | Email | Account (by name) |
| `03-property-types.csv` | Product (Family *Property*) | 12 | Product Code | — |
| `04-services.csv` | Product (Family *Agency Service*) + standard price | 6 | Product Code | — |
| `05-properties.csv` | Asset (the property) | 9 | Reference | Product (by code), Account (owner, by name) |
| `06-leads.csv` | Lead | 20 | Email | Property of Interest (by reference) |
| `07-deals.csv` | Opportunity | 8 | Name | Account (by name), Property (by reference) |
| `08-portal-publications.csv` | Asset (portal ad, child of the property) | 7 | Reference | Parent (property, by reference), Account (by name) |

## What the Data Import Wizard can do

Setup (gear icon) → Quick Find **Data Import Wizard** → **Launch Wizard**.

The wizard handles **Accounts and Contacts** and **Leads**. It doesn't import Products, Assets or Opportunities.

| File | How |
|---|---|
| `01-accounts.csv` | Wizard → Accounts and Contacts. Match on Account Name |
| `02-contacts.csv` | Wizard → Accounts and Contacts. Map `ref:AccountId` to *Account Name* so each contact lands on its household |
| `06-leads.csv` | Wizard → Leads. Leave `ref:Property_of_Interest__c` unmapped (the wizard can't look up an Asset by reference); set it by hand on the few leads you need |
| `03`, `04` (Products) | By hand: Product → New. For services, add the price in the Standard Price Book and, if you have one, the payment link in *Display URL* |
| `05`, `08` (Assets) | By hand: App Launcher → Assets → New. Create the property first; then each portal ad with *Parent Asset* = the property |
| `07` (Opportunities) | By hand, or convert a few leads (that creates the account, contact and deal in one step, and makes a good demo) |

By hand, the 12 types, 6 services, 9 properties, 7 ads and 8 deals take about an hour. That's why the seed script exists.

## Field mapping tips

- Picklist values must match exactly, including accents (`Família` ≠ `Familia`, `Certidão Permanente: no liens`).
- Multi-select values (onboarding checks, publish-on portals, buyer and tenant checks) are separated by `;` in the CSVs.
- Save CSVs as **UTF-8** to keep Portuguese characters (ã, ç, é) intact.
- Dates use `YYYY-MM-DD`.
- Payment links aren't in the CSVs: they belong to your own Stripe account.
- A property can't be saved as *Ready to Publish* or *Published* while *Missing for Portals* lists something. Import as *Draft* if you're not ticking the onboarding checklist.
