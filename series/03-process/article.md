# A deal you can't sign by accident: the sales process on Salesforce Starter, without code

> W2 of the series, for Fri 13 Nov 2026. ~1,500 words with tables. Process as it is in `force-app` today: Path `Default_Sales_Path`, flows `Deal_Verification_Checklist` and `Deal_Stage_Updates_Property_Status`, validation rules `Checklist_Required_To_Sign` and `Deal_Type_Required_After_Viewing`.
> Plan, visuals and CTA: [plan.md](plan.md). Tuesday follow-up: [followup-2026-11-17.md](followup-2026-11-17.md).

![One deal, end to end](deal-flow.png)

In a Portuguese property sale, the expensive mistakes don't happen at the first call. They happen at the end: a promissory contract signed on a house with a lien nobody checked, a deposit taken before the buyer's AML form was done, a tenant moved in before the lease was registered at Finanças.

None of that is a CRM feature problem. It's a process problem: the agent knew the rule, but nothing stopped the deal moving on without it.

Last Friday was the data model of Casa Douro, a real estate CRM built on **Salesforce Starter Suite**, the cheapest plan. This week is what runs on top of it: one deal, from the first enquiry to the signed contract, with guidance at every stage and one step you can't skip. All of it with standard tools, no Apex.

## The deal in seven stages

The deal is a standard Opportunity. Its stages are the agency's real steps, not Salesforce's defaults:

| Stage | What the agent does | What the system does |
|---|---|---|
| **New Enquiry** | Call within the hour: budget, zone, typology, timing, financing | The enquiry arrived by itself from a portal, the website or a "Meet me" booking, already linked to the property |
| **Viewing** | Book the visit, send the property sheet, log the feedback | Refuses to move on until the deal type (purchase or rental) is set |
| **Offer / Application** | Purchase: written offer and proof of financing. Rental: tenant application and income documents | Calculates commission, VAT and, for rentals, the tenant's effort rate |
| **Verification** | Open the checklist and tick every check | Shows progress as a percentage |
| **Negotiation** | Agree price, dates and conditions with both sides | |
| **Contract Signed** | CPCV signed and deposit paid, or lease signed and deposit received | Blocks this stage below 100%. Once saved, marks the property **Reserved** |
| **Closed Won** | Deed signed or keys handed; invoice the commission | Marks the property **Sold** or **Rented** |

## Guidance where the agent already is

Every stage has a few lines of guidance on the **Path**, the stage bar at the top of the deal. Not a manual in a shared drive: a short note in the exact place the agent clicks to move the deal on.

The notes are deliberately boring. "Call within 1 hour." "After the visit, log feedback as a call." "Confirm the commission with the owner." A new agent learns the agency's way of working from the deal itself, and an experienced one gets the reminder they'd otherwise skip on a busy Friday.

Path is included in Starter and needs no field at all. On a plan where every field counts, that matters.

## The checklist you can't skip

This is the heart of the process. Before a deal can be signed, someone has to verify the people and the property. In Portugal that list is long and very specific:

| Rental (tenant) | Purchase (buyer and property) |
|---|---|
| ID and NIF | KYC / AML form (Lei 83/2017) |
| Income proof: payslips, IRS | Source of funds |
| Employment confirmed | Mortgage approved, or cash buyer |
| Effort rate acceptable (~35%) | Caderneta Predial matches |
| Guarantor or rent insurance | Certidão Permanente: no liens |
| Previous landlord reference | Licença de Utilização |
| Deposit and first rent received | Energy certificate valid |
| Lease registered at Finanças | Ficha Técnica da Habitação |
| Inventory and meter readings | No condominium debts |
| | IMT and stamp duty paid |
| | CPCV signed, deposit paid |

Twenty checks. On Starter, twenty checkboxes would cost twenty of the deal's 25 fields. So they cost two:

- **One multi-select field per deal type.** Rental checks in one, purchase checks in another. Each check is a value, not a field.
- **A screen flow** behind a "Verification Checklist" action on the deal. It asks for the right list based on the deal type, explains each check in one line ("Certidão Permanente: owner confirmed, no mortgages, liens or seizures"), and lets the agent save half the list and come back later. When it saves, it says what's still missing.
- **A formula** counts the ticked values against the list for that deal type and shows a percentage. A second formula turns 100% into "complete".
- **A validation rule** does the rest: a deal can't reach *Contract Signed* or *Closed Won* unless the checklist is complete. The error tells the agent where to click.

That last part is the difference between a checklist and a process. A checklist is something people are asked to fill in. A validation rule is something they can't get around, including the agent who's sure this buyer is fine.

One more rule sits earlier in the deal: you can't move past *New Enquiry* without saying whether it's a purchase or a rental. The deal type drives the commission, the checklist and what the property becomes at the end, so it's the one thing that can't wait.

## The numbers the agent doesn't type

Formula fields do the arithmetic, so nobody does it in a spreadsheet next to the CRM:

- **Commission:** a percentage of the price for a sale (5% unless the deal says otherwise), a number of months of rent for a rental (one unless it says otherwise).
- **VAT:** 23% on the commission, and the total the agency invoices.
- **Effort rate:** for rentals, the rent divided by the tenant's net monthly income. The checklist's "effort rate acceptable" check has a number behind it.

Formulas count against the 25 fields like any other field. Here they earn it: each one replaces a calculation someone would otherwise get wrong once a month.

## Flows instead of Apex

Starter has no custom code in practice, so the automation is **Flow**, and only where a person would otherwise have to remember to do something:

- **Signing a deal reserves the property.** When a deal reaches *Contract Signed*, a record-triggered flow sets the property to *Reserved*. At *Closed Won* it becomes *Sold* or *Rented*, depending on the deal type. Nobody has to remember to update the listing, and the portals stop showing a house that's already taken.
- **Editing a property re-queues its ads.** Change the price or a feature and its portal ads are marked *Pending*, so the next sync sends the update. (How the ads reach the portals is next week.)
- **The checklist itself is a screen flow**, as above.

Three flows. That's the whole of the automation inside Salesforce. Everything that talks to the outside world (portals, the website, payments) runs outside it, which is the subject of the next two articles.

## The documents: the part that isn't done yet

A process this strict still ends in paper. Two contracts matter:

- the **mediation contract**, which the owner must sign before the agency may advertise the property (Lei 15/2013);
- the **CPCV** for a sale, or the **lease** for a rental, at *Contract Signed*.

Today the agent prints, signs, scans and ticks the box. The checklist records *that* a document exists; it doesn't hold it, and on Starter it shouldn't. The deal has no fields to spare, and the owner's NIF and ID number have no business sitting in CRM fields anyway.

What I'm setting up next follows the same rule as everything else in this build: no new fields, and no code inside Salesforce. Both versions start the same way: a "Send contract" button on the property (mediation) or on the deal (CPCV or lease) creates a Task. That's the whole request. What happens after it depends on how much the agency wants to pay.

**Option 1: the Standard plan, $1.40 per document, with AI doing the integration.**

- altaFlow's Standard plan: $1.40 per document at list price, and you only pay for what you send. No API at this level.
- The agent sends the contract from the altaFlow template, using the link on the Task. altaFlow emails the signed PDF when everyone has signed.
- An AI automation watches the agency inbox: it matches the signed PDF to the property, attaches it as a File, ticks the checklist and closes the Task. Anything it can't match with confidence stays on the Task for the agent.
- Lowest cost. One step less automatic, and one more moving part to watch.

**Option 2: the Enterprise plan, fully integrated.**

- The same small service that syncs the portals picks up the Task and starts the contract through the altaFlow API, pre-filled from the property and the people on the deal.
- Landlord and tenant (or seller and buyer) each review and approve the terms, then sign, in one flow. Each person types their own NIF and ID number in altaFlow, so they never sit in a CRM field.
- When everyone has signed, the PDF comes back by itself: it's stored as a File on the record, the checklist ticks itself, and the Task closes.
- Most automatic. Priced on request, by volume: you talk to sales.

For a five-agent agency, the maths is short: ten contracts a month on Standard is $14. Enterprise has to beat that plus the time the agent saves, and I'm waiting for its quote. Either way, until *Mediation contract signed* is ticked, the property can't go to the portals.

## Where this process stops

- **The checklist trusts the agent.** It records that a check was done, not the evidence. The documents live in the agent's email or a shared folder until e-signature and file storage close that gap.
- **One validation rule, one gate.** Only *Contract Signed* is enforced. An agency that wants approvals (a manager signs off on a discount, say) needs Approval Processes, which aren't in Starter.
- **Multi-select fields are awkward in reports.** You can filter on them, but "how many deals are stuck on the Certidão Permanente?" is a harder report than it would be with separate fields.
- **The lists are Portuguese.** Another country means another list. The pattern carries over; the content doesn't.
- **Lead conversion is manual.** The enquiry knows its property; when the agent converts it, they pick the property on the deal.

For a small agency closing a handful of deals a month, none of these hurts. For a network with a compliance team, they would.

## What I'd tell a small business

- **Write down the step you can't afford to skip, then make the system enforce only that one.** One hard gate is respected. Ten get worked around.
- **Put the guidance on the stage, not in a manual.** People read what's in front of them when they click.
- **Let formulas do the maths.** Commission and VAT typed by hand are wrong once a month.
- **Automate the "and then remember to…" steps.** Reserving the property when the contract is signed is exactly that.

## Next Friday

20 Nov: **integrations**. How the property gets to Idealista, Imovirtual and the website, how portal enquiries land in Salesforce by themselves, and how a plan with no Connected Apps still lets an outside service log in.

How do you stop a deal being signed before the checks are done: a rule in the system, or a person who signs off? I'd like to hear what works in your team.

#Salesforce #StarterSuite #SmallBusiness #CRM #RealEstate #SalesforceFlow #SalesforceAdmin

---

## Visuals

All in the LinkedIn draft (13 Nov).

1. **Hero:** `deal-flow.png`, from `deal-flow.svg` (generator `deal_flow_svg.py`; render as in `../02-data-model/plan.md`).
2. **GIF after the stage list:** `deal-start-to-closed-won-960.gif` (full size: `deal-start-to-closed-won.gif`). Deal *Rodrigues — Purchase T3 Cedofeita* in `SSuiteRealEstate`, New Enquiry → blocked at Contract Signed → checklist → Closed Won → property Sold. The fully ticked checklist frame was captured separately and composited over the loading frame.
3. **Path with guidance:** `path-guidance.png` (Douro Invest at *Verification*).
4. **Checklist screen:** `checklist-screen.png` (Douro Invest, 4 of 11 ticked).
5. **The block:** `checklist-block.png` (the validation error at 36%).
5. Optional carousel: 1 the seven stages, 2 twenty checks in two fields, 3 the gate, 4 formulas, 5 three flows, 6 limits.

## Facts to double-check before publishing

- **"Verification Checklist" not shown as a button on the deal page in the org** (13 Nov): the layout has the action, but the Lightning record page shows other actions (Slack, Create New Invoice). Article now says "action on the deal" (draft too). The GIF opens the action by URL. Optional: add it to the record page.
- Stage names, guidance text, checks and formulas match `force-app` today (13 Nov). Commission defaults: 5% for sales, 1 month for rentals; VAT 23%.
- Field count: Opportunity has 14 custom fields, so the "20 checkboxes would cost twenty of the deal's 25" line is a hypothetical, which is how it's worded.
- "Approval Processes aren't in Starter": check the Starter edition comparison before publishing; drop the bullet if unsure.
- Lead conversion: no Lead → Opportunity mapping for `Property_of_Interest__c` → `Property__c` in `force-app`. Check in the org; if it's mapped there (Setup → Lead field mapping), change the last limit.
- Lei 83/2017 (AML) and Lei 15/2013 (mediation) references: same as the checklist flow and `docs/e-signature.md`.
- Documents section now offers two options (13 Nov):
  - **Option 1: Standard + AI.** $1.40/document, list price on altaflow.com/pricing (checked 13 Nov 2026; Advanced/Enterprise are volume-based, contact sales). Check that Standard has no API before saying so. The AI inbox automation is NOT built: it's a plan. `docs/e-signature.md` Option A is manual; update it if Option 1 goes ahead.
  - **Option 2: Enterprise.** Built for the mediation contract (`altaflow.mjs`, `contracts.mjs`, not live). Landlord/tenant approval and the lease/CPCV "Send contract" on the deal are NOT built yet (today: only *Send Mediation Contract* on the property). Ask for approval steps in the Enterprise quote.
  - W1 promised "the integration article will show how the PDF comes back". If W3 can't show either option live, say so there.
- "Until that box is ticked, the property can't go to the portals": checked 13 Nov: *Mediation contract signed* is in `Missing_for_Portals__c`, which `Cannot_Publish_Incomplete` enforces.
- The opening examples (CPCV on a house with a lien, etc.) are illustrations of what the checks prevent, not a story from a real agency. Keep them general or replace with a real anonymised one.
