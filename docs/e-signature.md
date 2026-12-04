# E-signature: mediation contract with altaFlow (POC)

**Status (13 Nov 2026):** Option B (integrated) is **built and unit-tested, not deployed, waiting for an altaFlow Enterprise workspace**. It needs an altaFlow plan with API access.

**Decision (13 Nov 2026, revised the same day):** go with **Option B, integrated**, on the altaFlow **Enterprise** plan, which is the one that lists API access. Option A (standalone, manual PDF upload) is kept below as the fallback if Enterprise is too expensive for a small agency.

### What's built for Option B

| Where | What | State |
|---|---|---|
| Salesforce | Quick Action `Asset.Send_Mediation_Contract` (creates a Task, Subject "Send mediation contract", due in 7 days) on the property layout; also in `scripts/build/generate_metadata.py` | Validated with a dry-run deploy on the demo org; not deployed |
| Lambda | `src/altaflow.mjs`: JWT login, create a pre-filled flow, read a flow, download the signed PDF | Login and create-flow use calls known to work against the live API; read and download are **not yet verified** |
| Lambda | `src/contracts.mjs`: Not Started Tasks → flows; completed flow → S3 `contracts/<ref>/`, File on the property, *Mediation contract signed* ticked, Task Completed; safety net for Tasks In Progress since before yesterday | Unit-tested |
| Lambda | `POST /webhooks/altaflow?token=…` in `index.mjs`; contracts run on the existing 15-minute schedule; off until `altaflow-config` is set | Syntax-checked; dormant without config |
| AWS | `template.yaml`: `s3:PutObject` on `contracts/*` only; lifecycle 10 years on `contracts/`. CloudFront reads `photos/*` only, so contracts are never public | Not deployed |
| Secrets | One SSM SecureString `altaflow-config` (JSON: orgId, templateId, documentId, clientId, userId, privateKey, webhookToken), set with `./set-secret.sh altaflow-config` | Not set |
| Tests | `node --test integrations/listing-api/test/contracts.test.mjs` | 11/11 pass |

Differences from the original design below: the agent's signing link goes on the Task (no separate email), the six SSM parameters became one JSON parameter, and the Task is matched by the flow id in its Description (SOQL can't filter a long text field, so the match is done in code over open Tasks).

### Ask for the Enterprise quote

- API access (JWT/OAuth app in DevHub) for one organization
- Bots: *Pre-fill via API* and *Send webhook on documents completion*
- Volume: about 10 mediation contracts a month (2 signers each), later CPCV/lease contracts at a similar volume
- EU data residency, if available
- A sandbox or test workspace for the POC

### Steps once the workspace exists

1. DevHub: create the API app, upload the public key, note the client id and the API user's UUID.
2. Build the PT template, two roles (Agency, Owner), fields named as in `contractFields()` in `contracts.mjs` (or change that function to match), and install the two bots.
3. `./set-secret.sh altaflow-config`, deploy the stack, deploy the Quick Action and layout.
4. Subscribe the webhook bot to `https://<API URL>/webhooks/altaflow?token=<webhookToken>`.
5. One test contract on a demo property, to a test address. Log the flow JSON once and check the three **not yet verified** points in `altaflow.mjs` (flow status field, template id field, PDF download endpoint).
6. Add an end-to-end check to `scripts/test/regression.mjs`.

## Option A: standalone, with a manual step for the PDF (fallback)

### Flow

```
Agent (Salesforce)                  altaFlow (web app)                     Owner
      |                                    |                                  |
 1 "Prepare mediation contract"            |                                  |
   on the property: screen flow shows      |                                  |
   the contract data, creates a Task       |                                  |
      |--- 2 open the template link ------>|                                  |
      |    paste the data, fill            |                                  |
      |    commission, term, exclusivity,  |                                  |
      |    sign as Agency                  |                                  |
      |                                    |--- 3 email invite -------------->|
      |                                    |<-- 4 NIF, ID no., sign ----------|
      |<-- 5 "completed" email, PDF -------|                                  |
 6 upload the PDF to Files on the property |                                  |
 7 tick "Mediation contract signed", close the Task                          |
```

### Salesforce side: no new fields, no code

| Piece | What it does |
|---|---|
| **Screen flow `Prepare_Mediation_Contract`** (Quick Action on the property) | Shows in one block everything the contract needs, ready to copy: property reference, address, zone, typology, area, asking price, listing type, owner name, email and phone (Account + primary Contact). Shows the altaFlow template link. Creates a Task *Mediation contract* (Related To = property, Status *In Progress*, due in 7 days) so it shows up on the agent's to-do list |
| **Task** | The only tracking. The agent closes it when the PDF is on the record. An open, overdue Task means the owner hasn't signed |
| **Files on the property** | The signed PDF, uploaded by drag and drop. Agents open it from the record |
| **Onboarding item** *Mediation contract signed* (`Onboarding_Checks__c`, already exists) | Ticked by hand after the upload. It already blocks publishing through *Missing for Portals* |
| **List view** "Mandates waiting for signature" on Tasks | Open *Mediation contract* Tasks, oldest first |

The same pattern works for the deal contracts later (CPCV or lease at *Contract Signed*): a Task on the deal, the PDF in the deal's Files, and the existing checklist items *CPCV signed and deposit paid* / *Deposit and first rent received* ticked by hand.

### altaFlow side

- **One template:** *Contrato de Mediação Imobiliária* (PT), built from the agency's lawyer-approved text.
- **Two roles, in order:**
  - **Agency:** property and owner data (pasted from the screen flow), commission %, exclusive or not, term in months, special conditions; signs first.
  - **Owner:** NIF, ID document number and type, marital status if needed; signs second.
- **Notifications:** the owner gets the invite and reminders from altaFlow. When everyone has signed, altaFlow emails the completed document to the agent (*to confirm*: that the email carries the PDF, or a link to download it).
- **No bots that need an API plan.** Nothing calls Salesforce or AWS.

### The manual step, and how to keep it honest

The weak point is step 6: the PDF arrives in the agent's inbox and has to be uploaded. Three things keep it from being forgotten:

1. The Task stays open until it's done, and shows as overdue after 7 days.
2. The property can't be published until *Mediation contract signed* is ticked (existing validation rule).
3. A weekly look at the list view "Mandates waiting for signature".

What it can't do: prove that the PDF on the record is the one that was signed. If the agency ever needs that, it's Option B.

### Privacy

- The owner's NIF and ID number exist only in the signed PDF, in altaFlow and in the File on the property. Never in Salesforce fields.
- The agent's inbox gets a copy of the signed PDF. Ask agents to delete it after upload, or point the completion email at a shared agency mailbox.
- altaFlow keeps the document too. Check its retention settings and the EU data residency question below.

### Costs

Per document, on whichever plan has e-signature. The free plan reported on review sites (about 10 credits a month) may be enough to test; check what a credit buys (one signed document, or one per signer) before quoting a monthly figure.

### To do for Option A

1. Create an altaFlow account (with the agency's own email) and check what the free or cheapest plan includes.
2. Build the PT template with the two roles; send one test contract to a second address of our own.
3. Check what the completion email contains (PDF attached or link) and whether the audit trail is in the PDF.
4. Build the screen flow `Prepare_Mediation_Contract` and its Quick Action; add the Task list view.
5. Add a "Mediation contract" step to `series/01-real-estate/setup-checklist.md` and the agent guide.

## Option B: integrated (chosen; needs the Enterprise plan)

Everything below is the original design; "What's built for Option B" at the top lists where the code differs. It replaces the manual steps 2 and 5–7 with the Lambda and a webhook, and needs an altaFlow plan with API access and the *Send webhook on documents completion* bot.

## Why this step

In Portugal an agency may only advertise a property after the owner has signed a written **contrato de mediação imobiliária** (Lei 15/2013), including the agreed commission. The kit already tracks this as the onboarding item *Mediation contract signed* on the property (`Onboarding_Checks__c`). Today the agent prints, signs and scans the contract, then ticks the item by hand.

With e-signature:

1. The agent asks for the contract from Salesforce.
2. altaFlow builds it from a template, pre-filled with the property and the owner.
3. The agent and then the owner sign online.
4. The signed PDF is stored next to the property, and the checklist item is ticked automatically.

## Why altaFlow

altaFlow (airSlate) combines document templates, fillable roles, e-signature and bots in one workflow. Its API starts pre-filled workflows (JWT bearer token, `POST …/templates/{template}/flows`), and that call is known to work, so the sending half is the safe part. The receiving half uses its **Send webhook on documents completion** bot. Other e-signature tools (signNow, DocuSign, Dropbox Sign) would fit the same design: only the Lambda's altaFlow client would change.

## Flow

```
Agent (Salesforce)        Lambda (AWS)                      altaFlow                    Owner
      |                        |                                |                          |
 1 Task "Send mediation        |                                |                          |
   contract" on the property   |                                |                          |
      |---- sync every 15 min->|                                |                          |
      |                     2 read property + owner contact     |                          |
      |                        |-- 3 create flow, pre-filled -->|                          |
      |                        |<-- flow id + role links -------|                          |
      |<-- 4 Task: In Progress, agent signing link -------------|                          |
 5 agent fills commission,     |                                |                          |
   exclusivity, term; signs -------------------------------------->|                          |
      |                        |                                |-- 6 email invite ------->|
      |                        |                                |<-- 7 NIF, ID no., sign --|
      |                        |<- 8 webhook (flow completed) --|                          |
      |                     9 check the flow via the API,       |                          |
      |                       download the signed PDF           |                          |
      |                    10 S3 contracts/<ref>/…pdf           |                          |
      |<- 11 File on the property, Task Completed, checklist ticked                        |
```

### 1. The agent asks for the contract

There are no new fields: the Asset object is at 25/25. The request is a standard **Task** on the property:

- Subject `Send mediation contract`
- Related To (`WhatId`) = the property
- Status `Not Started`

The kit can add this as a Quick Action ("Send mediation contract") on the property page.

### 2–4. Sending: `POST /contracts/send`, run by the existing schedule

Every 15 minutes the EventBridge run that already syncs portal ads also looks for open Tasks with that subject. For each one, the Lambda:

1. Reads the property: reference, headline, address, zone, typology, area, asking price, listing type.
2. Reads the owner: the Account and its primary Contact (name, email, phone). If there's no contact with an email, the Task gets an error in its Description and stays Not Started.
3. Creates an altaFlow flow from the mediation contract template with these values pre-filled. This is the same call as the proven partner flow: `POST https://api.airslate.io/v1/organizations/{org}/templates/{template}/flows` with `documents[].fields[]`, and the template needs the **Pre-fill via API** bot at workflow level.
4. Writes back to the Task:
   - Status `In Progress`
   - Description = altaFlow flow id, plus the agent's signing link
   - an email to the agent with the same link

   The flow id is what links the webhook back to the property.

### 5–7. Signing, in altaFlow

The template has two roles, in order:

| Role | Fills in | Signs |
|---|---|---|
| Agency (the agent) | commission %, exclusive or not, contract term (months), special conditions | yes |
| Owner | NIF, ID document number and type, marital status if needed | yes |

The owner's personal identifiers are typed into altaFlow and stay **only in the signed PDF**. They are never copied into Salesforce fields. altaFlow emails the owner the invite after the agent signs, and sends reminders.

### 8–11. Receiving the PDF: `POST /webhooks/altaflow`

The **Send webhook on documents completion** bot is installed on the template. We subscribe our callback URL once with `POST https://bots.airslate.com/webhook-bot/v2/subscription` and the bot's Authorization token. The callback URL carries our own random token, the same pattern as `/webhooks/{portal}`:

```
https://<API URL>/webhooks/altaflow?token=<altaflow-webhook-token>
```

The bot posts `flow_id`, `slate_id`, `revision_id`, `organization_id` and `slate_addon_id`. The Lambda then:

1. **Checks the token.** If it's wrong, it returns 401.
2. **Checks with altaFlow, and doesn't trust the payload:** it fetches the flow from the altaFlow API with our own token and confirms three things: it belongs to our organization, it was made from our mediation template, and it is completed.
3. **Finds the Task** whose Description holds that flow id. If none, it logs the event and returns 200, so altaFlow doesn't retry for an unknown flow.
4. **Downloads the completed PDF** from the altaFlow API (*to confirm*: the exact endpoint for completed documents. altaFlow lists "Download completed documents" as an API feature, but the public page doesn't show the path).
5. **Stores the PDF in S3**: `s3://casa-douro-photos-…/contracts/<ref>/mediacao-<yyyy-mm-dd>.pdf`, private, with SSE-S3 encryption. It reuses the photos bucket, under a prefix that CloudFront can't read, so there's no new bucket. Lifecycle: keep 10 years, then delete.
6. **Attaches the PDF in Salesforce** as a File on the property: a `ContentVersion` with `FirstPublishLocationId` = the property, so agents open it from the record.
7. **Ticks** *Mediation contract signed* in `Onboarding_Checks__c`, and sets the Task to `Completed` with the signing date.
8. **Returns 200.** Steps 5–7 are idempotent per flow id, so a retried webhook does no harm.

If the PDF download fails, the Lambda returns 500. altaFlow retries three times, one hour apart, and the bot log shows the failure. As a safety net, the 15-minute run also picks up Tasks that have been In Progress for more than a day and checks their flow status.

## Changes to the kit (when built)

| Where | Change |
|---|---|
| Salesforce | Quick Action "Send mediation contract" (Task, preset subject) on the property page; nothing else, no new fields |
| Lambda | `src/altaflow.mjs` (token, create flow, get flow, download PDF), `POST /webhooks/altaflow`, the Task check in the scheduled run |
| AWS | S3 lifecycle rule for `contracts/`; IAM `s3:PutObject` on `contracts/*` |
| SSM | `altaflow-org-id`, `altaflow-template-id`, `altaflow-user-id`, `altaflow-private-key` (JWT), `altaflow-webhook-token`, `altaflow-bot-token` |
| altaFlow | mediation contract template (PT), two roles, bots: Pre-fill via API, Send webhook on documents completion |

## Security and privacy

- **Callback:** the webhook URL has a random token, and every webhook is checked against the altaFlow API before anything is written. A forged call can't attach a document.
- **Secrets:** the altaFlow private key and tokens live in SSM SecureString, like the Salesforce key.
- **Storage:** signed contracts never go through CloudFront, and the S3 prefix is private.
- **Owner data:** the NIF and ID number exist only inside the PDF, in S3 and in the Salesforce File. Agents who can see the property can open the File, so keep File sharing as it is.
- **Legal validity:** altaFlow signatures are simple or advanced electronic signatures under eIDAS. For a mediation contract that's normally enough as "written form", but have the agency's lawyer confirm this before going live. A qualified signature (Chave Móvel Digital / Cartão de Cidadão) would need a different provider.

## Costs

See [costs.md](costs.md). Roughly €15–€20 a month for ~10 new mandates, if the volume-based Standard plan covers what we need. The API may require a higher plan: see "To confirm".

## To confirm in an altaFlow test workspace

1. **Plan:** which plan includes API access and the paid webhook bot. The pricing page lists "API access" only under Enterprise, while the Standard plan is "from $1.40 per document".
2. **PDF download:** the endpoint for a completed flow's PDF, and whether it returns the signed document with its audit trail.
3. **Webhook payload:** the bot's exact payload, whether it sends one webhook per flow or per document, and whether a request signature is available.
4. **Pre-fill:** date and number formats for pre-filled fields. In the partner POC, a start date in YYYY-DD-MM was dropped.
5. **Region:** EU data residency. The bot host shown is `bots.airslate.com` (US); check whether an EU workspace exists.
