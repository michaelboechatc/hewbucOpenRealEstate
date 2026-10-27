# From WhatsApp chaos to a clear pipeline: a real estate agency on Salesforce Starter Suite

> Article 01 of the series. Target: 1,000–1,200 words. Hero image: dashboard screenshot.
> Fill each `[SCREENSHOT: …]` from `screenshots/` and each `[NUMBER]` from the setup checklist.

[SCREENSHOT: 08-dashboard.png — Agency Overview dashboard]

## The business

Casa Douro Imóveis is a fictional five-agent agency in Porto. They sell, buy and rent homes across Porto, Foz, Matosinhos, Gaia and Maia.

Their week looks like a lot of small agencies I know:

- Leads arrive from Idealista, Imovirtual, the website, walk-ins and phone calls, and each agent keeps them in a different place
- Follow-ups depend on memory and WhatsApp scroll-back
- The owner asks "what's closing this month?" every Monday, and it takes an hour of spreadsheets to answer
- Foreign buyers referred by relocation partners get lost between email threads

The goal: one place for every lead and deal, without hiring a consultant or a developer.

## The setup: [NUMBER] minutes, no code

### 1. Lead sources that match reality

Lead sources were replaced with the channels the agency uses: Idealista, Imovirtual, Website, Referral, Walk-in and Phone. That makes the "where do our best clients come from?" report possible.

### 2. A few fields that matter in real estate

[Draft: Interest Type, Budget, Preferred Area and Property Type on leads; Deal Type, Property Ref and Commission on opportunities. One sentence on why each matters.]

[SCREENSHOT: 02-lead-fields.png]

### 3. A pipeline that speaks Portuguese real estate

Generic stages like "Prospecting" don't fit. The pipeline follows how a deal moves in Portugal:

New Enquiry → Viewing Scheduled → Offer Made → Negotiation → **CPCV Signed** → **Escritura** (closed)

[SCREENSHOT: 03-pipeline-kanban.png]

### 4. Importing the existing spreadsheet

[Draft: Data Import Wizard, ~[NUMBER] records in [NUMBER] minutes. Mention that opportunities can't be imported this way in Starter, and what you did instead.]

[SCREENSHOT: 04-import-wizard.png]

### 5. Capturing website leads automatically

[Draft: web-to-lead form on the agency site, leads arrive tagged "Website".]

### 6. Email that agents will use

[Draft: "New listings in your area" template, sent to a segment of buyers interested in one area.]

[SCREENSHOT: 06-email-template.png]

### 7. The Monday-morning dashboard

Four charts replace the owner's spreadsheet: pipeline by stage, leads by source, deals closing this month and commission forecast.

## A day in the life: Inês's T2 in Matosinhos

1. 09:12. Inês fills in the website form: T2, Matosinhos, €260k budget. **[SCREENSHOT]**
2. 09:30. The agent sees her in the "New leads" list, calls her, logs the call. **[SCREENSHOT]**
3. 10:05. Viewing booked, lead converted to an opportunity. **[SCREENSHOT]**
4. Next week: offer, then CPCV. Each stage change shows up on the dashboard. **[SCREENSHOT]**

No spreadsheet, no WhatsApp search, and the owner sees it without asking.

## Where it stops

Starter Suite fits this agency today, but be clear about the limits:

- **No API access.** No direct sync with Idealista or Imovirtual feeds, no property portal integration, no Data Loader. Portal leads come in by email or manual entry.
- **No sandbox.** You change the live org, so make changes carefully and keep a checklist (mine is on GitHub: [LINK]).
- **No property inventory object.** Properties live as fields on opportunities. *[Verify custom objects in Starter.]* An agency with hundreds of listings will want a proper Property object.
- **Limited automation.** [Draft: note what Flow/automation was or wasn't available.]

**When to move to Pro Suite:** when you need portal integrations, a property catalogue, or more than [NUMBER] agents with different permissions.

## Takeaway

[Draft: 2–3 sentences. A five-agent agency can go from scattered leads to a real pipeline in an afternoon. Start small, add complexity only when it hurts.]

---

Next in the series: **[02 — industry]**. Which industry should I cover after that? Let me know in the comments.

#Salesforce #RealEstate #SmallBusiness #CRM #StarterSuite #Portugal
