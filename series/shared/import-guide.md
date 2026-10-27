# Importing demo data into Starter Suite

**Recommended:** load everything with `node scripts/seed/seed.mjs --org <alias>` (Starter's API works). This guide is the manual alternative with the **Data Import Wizard**. Note the CSV headers are Salesforce API names, so map them by hand in the wizard.

## Where to find it

Setup (gear icon) → search **Data Import Wizard** → **Launch Wizard**.
In some Starter orgs it also appears under the guided setup as **Import Data**.

## Import order

Import in file-number order so lookups resolve by name:

| File                    | Wizard object                | Match on       | Notes |
|-------------------------|------------------------------|----------------|-------|
| `01-accounts.csv`       | Accounts and Contacts        | Account Name   | Import accounts first, alone |
| `02-contacts.csv`       | Accounts and Contacts        | Email          | `Account Name` column links each contact to its account |
| `03-leads.csv`          | Leads                        | Email          | Set **Lead Source** from the file |
| `04-opportunities.csv`  | ⚠️ Not supported by the wizard | —            | See below |

## Opportunities

The Data Import Wizard does **not** support Opportunities. Data Loader does, but it needs API access, which Starter lacks.

Options:

1. **Create them by hand** (recommended for the demo): `04-opportunities.csv` has 8 rows, which takes about 10 minutes. It also gives you screenshots of the opportunity screen for the article.
2. **Convert leads**: convert 3–4 of the leads in `03-leads.csv`. Converting creates the account, contact and opportunity in one step, and it shows a real workflow for the article.

Check whether your Starter org has a native **Import** button on the Opportunities list view. Some newer Starter releases add simplified importers, and it's worth a line in the article if so.

## Field mapping tips

- Column headers in the CSVs match the standard field labels, so the wizard auto-maps most of them.
- Custom fields (for example `Property Type`) must exist **before** import. Create them first (see `setup-checklist.md`).
- Picklist values must match exactly, including accents (`Imóvel` ≠ `Imovel`).
- Save CSVs as **UTF-8** to keep Portuguese characters (ã, ç, é) intact.
- Dates use `YYYY-MM-DD`.

## Rebuilding a fresh trial

1. Create custom fields and picklist values (checklist steps 1–3)
2. Import accounts → contacts → leads
3. Create opportunities by hand or by lead conversion
4. Finish the remaining checklist steps (email template, dashboard)
