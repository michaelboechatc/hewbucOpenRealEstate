# Casa Douro Imóveis — Starter Suite setup checklist

Do these steps in order in a fresh trial. Time each step to cite real numbers in the article.
📸 = take a screenshot for the article (save to `screenshots/` with the step number, for example `03-pipeline-stages.png`).

Fields marked *verify* may differ in your Starter release. Note what you find.

---

## 0. Company basics (~3 min)

- [ ] Setup → Company Information: name `Casa Douro Imóveis`, locale `Portuguese (Portugal)` or `English (Portugal)`, currency `EUR`, time zone `Europe/Lisbon`
- [ ] Add your logo (optional)
- [ ] 📸 Starter home / guided setup screen

## 1. Lead sources (~2 min)

Leads → Lead Source picklist. Replace the defaults with:

- `Idealista`
- `Imovirtual`
- `Website`
- `Referral`
- `Walk-in`
- `Phone`

## 2. Custom fields (~8 min) — *verify custom fields are available in Starter*

**On Lead**

| Label            | Type     | Values |
|------------------|----------|--------|
| Interest Type    | Picklist | Buy, Sell, Rent, Invest |
| Budget (€)       | Currency | — |
| Preferred Area   | Picklist | Porto Centro, Foz do Douro, Boavista, Matosinhos, Vila Nova de Gaia, Maia |
| Property Type    | Picklist | Apartment, House, Land, Commercial |

**On Opportunity**

| Label            | Type     | Values |
|------------------|----------|--------|
| Deal Type        | Picklist | Buy, Sell, Rent |
| Property Ref     | Text(20) | for example `CD-2026-014` |
| Property Type    | Picklist | Apartment, House, Land, Commercial |
| Commission (%)   | Percent  | — |

- [ ] Add the new fields to the page layouts
- [ ] 📸 Lead record with custom fields

## 3. Pipeline stages (~5 min)

Opportunity → Stage picklist. Replace the defaults with:

| Stage                | Probability | Meaning |
|----------------------|-------------|---------|
| New Enquiry          | 10%         | First contact, need qualified |
| Viewing Scheduled    | 25%         | Visit booked |
| Offer Made           | 50%         | Buyer made an offer |
| Negotiation          | 70%         | Price and terms agreed in principle |
| CPCV Signed          | 90%         | Promissory contract (Contrato-Promessa) signed |
| Closed Won — Escritura | 100%      | Deed signed |
| Closed Lost          | 0%          | — |

- [ ] 📸 Pipeline (Kanban) view of opportunities

## 4. Import data (~8 min)

Follow `../shared/import-guide.md`:

- [ ] `data/01-accounts.csv`
- [ ] `data/02-contacts.csv`
- [ ] `data/03-leads.csv`
- [ ] Opportunities: create from `data/04-opportunities.csv` by hand, or convert 3–4 leads
- [ ] 📸 Data Import Wizard mapping screen
- [ ] 📸 Leads list view after import

## 5. Web-to-lead form (~5 min)

- [ ] Setup → Web-to-Lead (or Starter's lead capture form): fields First Name, Last Name, Email, Phone, Interest Type, Preferred Area, Budget, Description
- [ ] Lead Source default: `Website`
- [ ] Save the generated HTML to `templates/web-to-lead.html` (the form posts to Salesforce directly, so it works without API access)
- [ ] 📸 Form builder

## 6. Email template (~5 min)

- [ ] Create an email template from `templates/email-new-listings.html` (name: `New listings in your area`)
- [ ] Send a test to yourself
- [ ] 📸 Template in the editor and in your inbox

## 7. Email campaign (optional, ~5 min) — *verify Starter marketing features*

- [ ] Create a segment: Leads where Interest Type = Buy and Preferred Area = Foz do Douro
- [ ] Send `New listings in your area` to that segment
- [ ] 📸 Campaign results screen

## 8. Dashboard (~8 min)

Create the report first, then add each one to a dashboard called `Agency Overview`:

- [ ] **Pipeline by stage**: Opportunities grouped by Stage, sum of Amount (bar chart)
- [ ] **Leads by source**: Leads grouped by Lead Source, count (donut)
- [ ] **Deals closing this month**: Opportunities with Close Date = this month (table)
- [ ] **Commission forecast**: Opportunities with Amount × Commission (%) (metric). *Verify formula support; fall back to Amount if not available*
- [ ] 📸 Finished dashboard (this is the article's hero image)

## 9. Day-in-the-life walkthrough (~5 min)

Run this live and screenshot each step:

1. [ ] Submit the web form as "Inês Carvalho" interested in a T2 in Matosinhos
2. [ ] Lead shows up in the list → log a call
3. [ ] Convert the lead → opportunity at `Viewing Scheduled`
4. [ ] Move to `Offer Made`, then `CPCV Signed`
5. [ ] Check that the dashboard updated

---

**Total time:** ______ min (record for the article)

## Findings log

Write down anything surprising (missing features, workarounds, nice touches). These make the best "Where it stops" content.

- 
