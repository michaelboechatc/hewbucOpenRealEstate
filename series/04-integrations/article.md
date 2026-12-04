# One small service between Salesforce Starter and the rest of the world: portals, website and "Meet me"

> W3 of the series, for Fri 20 Nov 2026. ~1,600 words with tables. Integration as it is in `integrations/listing-api` today: `sync.mjs`, `portals.mjs`, `olx.mjs`, `meet.mjs`, `photos.mjs`, `index.mjs`; External Client App `Casa_Douro_Listing_API`; Asset fields `Sync_Status__c`, `Synced_Hash__c`, `Portal__c`, `Missing_for_Portals__c`.
> Blog draft: `salesforce-starter-integrations-portals-website` (Mr Hewbuc blog, draft branch). LinkedIn short post: [linkedin-post.md](linkedin-post.md). Check list at the end.

![Casa Douro: Salesforce Starter in the middle, one small cloud service between it and the portals, the website and the photos](architecture.png)

A small estate agency in Porto lists every property on three or four portals: Idealista, Imovirtual, Casa SAPO, SUPERCASA. Each has its own back office. Change a price and someone logs in four times. Sell a house and the ad stays up for a week, because nobody remembered the fourth portal. The enquiries come back the same way: four inboxes, retyped into the CRM, or not at all.

That's the job of an integration: the property is written once, in one place, and everything else follows.

[Last Friday was the deal](/blog/salesforce-starter-sales-process-without-code/), from enquiry to signed contract, on **Salesforce Starter Suite**, the cheapest plan. This week is everything that leaves Salesforce and comes back: portal ads, the website, viewing requests and the photos. On a plan with no custom code.

## The constraint: Starter can't run your code

Starter has no Apex in practice, so Salesforce can't call a portal by itself. What it does have is the API: my Starter trial accepted REST and Metadata API calls, up to 15,000 a day.

So the integration runs **outside** Salesforce and talks **to** it:

| Piece | Where | Why |
|---|---|---|
| Properties, ads, leads, calendar | Salesforce Starter | The agent's daily tool; the single place where a property is edited |
| Listing service | One AWS Lambda function, Node.js, no libraries | Starter can't run custom code; this can |
| Schedule | Every 15 minutes | Sends only what changed |
| Website and photos | Static site and private storage behind a CDN | Starter has no public website for listings, and 1 GB of file storage |
| Secrets | AWS Parameter Store | Keys never in Salesforce fields, never in git |

One function, about 1,800 lines. It costs nothing at this volume: a few thousand runs a month sit inside AWS's always-free tier.

## How an outside service logs in

The service needs a Salesforce login that no person types. On Starter, Connected Apps are blocked, so the way in is an **External Client App**, the newer packaging of the same idea:

- **JWT bearer flow.** The service signs a short token with a private key; Salesforce checks it against the certificate on the app. No password, no refresh token stored anywhere.
- **Admin-approved users only.** The app is pre-authorised for one permission set, *Listing API Integration*. Only the API user holds it.
- **One user, narrow rights.** That user can read properties and leads and write ads, leads and events. Nothing else.
- **Deployed as files.** The External Client App and its policies are metadata in the project, so a fresh org gets the same app in the same deploy.

The private key lives in AWS Parameter Store, encrypted. If it leaks, you replace the certificate on the app and the old key stops working.

## A property ad is a record, not a field

Each portal ad is a **Portal Publication**: a child Asset under the property, one per portal. On a plan with one custom object and 25 fields per object, a child record costs four fields on Asset, not four fields per portal:

| Field | What it holds |
|---|---|
| **Portal** | Idealista, Imovirtual, Casa SAPO, SUPERCASA, Website |
| **Sync Status** | Pending, Synced or Error |
| **Synced Hash** | A fingerprint of what was last sent |
| **Status** (standard) | The portal's own state: Draft, Published, Paused, Rejected, Removed |

Standard Asset fields take the rest: the portal's advert id in *Serial Number*, the last error in *Description*. The agent sees every ad, its state and its last error on the property, in one related list.

## Write once, publish everywhere

The flow from last week does the Salesforce half. **Editing a property marks its ads *Pending*.** Every 15 minutes the service asks Salesforce for three things:

1. **New ads**: a live property with a portal ticked and no publication yet → publish.
2. **Changed ads**: *Pending* or *Error*, and the content fingerprint differs from the last one sent → update.
3. **Ads to take down**: the property is no longer live (reserved, sold, rented or withdrawn), or the portal was unticked → remove.

The fingerprint is the quiet part that matters. It covers only what a portal shows: price, area, description, photos. An agent who edits an internal note doesn't re-send forty ads. A property touched but not visibly changed goes back to *Synced* without a call to the portal.

Then the service writes the result back on the publication: *Synced* with the ad's URL, or *Error* with the portal's message. The agent doesn't open four back offices to find out why an ad is missing. It says so on the property.

And the step before any of this: **a property can't go out until it's complete.** One formula, *Missing for Portals*, lists what's still open: energy rating, price, area, address, six photos, the signed mediation contract, the usage licence. A validation rule refuses *Ready to Publish* while that list isn't empty. The portals never get a half-finished listing, and the agency never advertises a house without the owner's signed contract.

## Two kinds of portal

Portuguese portals come in two kinds, and the service speaks both:

| | Push (API) | Pull (XML feed) |
|---|---|---|
| **Portals** | Imovirtual (through OLX's partner API) | Idealista, Casa SAPO, SUPERCASA |
| **How** | The service creates, updates and deletes each ad | The portal downloads one file of all live listings, on its own schedule |
| **Status back** | Signed webhooks: published, rejected, removed | None: the next download reflects the change |
| **Access** | OAuth connection per agency, after OLX approves the app | A partner agreement with each portal |

The feed is one URL per portal, protected by a token, built live from Salesforce. The push side follows OLX's rules to the letter, including the ones you only learn in testing: a webhook must be answered within two seconds, so the service acknowledges at once and does the work in a second run.

## What the service does for Imovirtual

Imovirtual is the test case: the first portal connected by API, through OLX, its owner. Here is what the service does, step by step, with the demo property I test with: CD-2026-028, a one-bedroom flat to rent in Matosinhos at €950 a month.

1. **The agent ticks Imovirtual on the property.** Nothing else. No second login, no copy and paste.
2. **The service checks the property is complete.** Price, area, energy rating, photos, signed contract. If anything is missing, the ad doesn't go out and the property says why.
3. **It turns the property into an Imovirtual ad.** Portals don't take free text: they want their own categories and their own list of characteristics. The service translates "T1, for rent, 54 square metres, 3rd floor, energy C" into Imovirtual's terms, so the agent never learns a portal's vocabulary.
4. **It protects what shouldn't be public.** The ad shows the area, Matosinhos, not the street. The owner's name, the address and the commission never leave Salesforce.
5. **It sends the ad and waits for the portal's answer.** Imovirtual reviews it and replies in its own time: published, rejected or removed.
6. **The answer lands on the property in Salesforce.** The agent sees _Published_ with the link to the live ad, or _Rejected_ with the portal's reason. No back office to open.
7. **It keeps the ad in step with the property.** A new price goes out within 15 minutes. When the flat is rented, the ad comes down by itself.

What the agency gets: one place to edit, an ad that is always in step, and the portal's verdict next to the property instead of in another inbox.

Today the service stops one step before sending. The Imovirtual ad is prepared and logged, and its status in Salesforce stays _Draft_. OLX's test rules also apply: test ads must say they are tests, and no more than five can be live at once. Once OLX approves the app, the same ad goes out for real.

## Enquiries come back by themselves

The other direction matters more to the agent. **Every enquiry lands in Salesforce as a Lead, already linked to the property:**

- **Portal enquiries** arrive by webhook and become Leads with the portal as the source.
- **Website forms** post to the same service and become Leads with *Website* as the source.
- **"Meet me"** does one step more.

"Meet me" is a button on every listing on the website. The visitor picks a time for a call. The service then:

1. finds the Lead by email or phone, or creates one;
2. links the property to it;
3. books an Event in the listing agent's Salesforce calendar;
4. sends the visitor a calendar invite (`.ics`) for the call.

The agent opens Salesforce in the morning and the call is already in the calendar, with the person and the property on it. That's the *New Enquiry* stage from last week, filled in before anyone touched it. It runs on a public page, so it has a hidden honeypot field, input limits and only public listing fields: no owner, address or commission ever leaves Salesforce through it.

## Photos without Salesforce storage

Portals want 6 to 30 photos per property, at public URLs. Starter has 1 GB of file storage. Those two don't fit, so photos never go into Salesforce:

- The agent sends the owner an **upload link**, signed and valid for seven days, for that property only.
- The owner's phone **resizes each photo and strips the GPS data** before it leaves the device, then uploads it straight to private storage.
- The agent **reviews and approves**. Approved photos go live on the website and in every portal ad on the next sync.
- At six approved photos, the property's onboarding checklist **ticks itself**.

Salesforce keeps the checklist tick and the ad status. The images live next to the website, for about five cents a month.

## What's live and what's waiting

| Part | State, 20 Nov 2026 |
|---|---|
| Salesforce login (External Client App, JWT) | Live in the demo org |
| Website, live listings, "Meet me", lead intake | Live on the demo site |
| Photo upload, review and publish | Live |
| XML feeds for Idealista, Casa SAPO, SUPERCASA | Built, generic format; each portal sends its own spec with the partner agreement |
| Imovirtual push (OLX partner API) | Built, including OLX's test-account rules; runs as a dry run (ads prepared and logged, nothing sent) until OLX approves the app |
| Signed mediation contract coming back | Built and unit-tested, not deployed; waiting for the e-signature quote (see last week) |

I said last month that this article would show the signed PDF coming back by itself. It can't yet: the integrated e-signature plan is still being priced. The code is there; the switch isn't on.

## Where this stops

- **15 minutes is not real time.** A price change reaches the portals within a quarter of an hour. For a small agency that's fine; for a flash sale it isn't.
- **The API budget is generous, not infinite.** The sync and "Meet me" use a few hundred calls a day out of 15,000. An agency that also connects a phone system, a marketing tool and an accounting package will have to count.
- **Every portal is its own project.** The feed format, the categories, the approval: each portal has its own rules and its own timeline. The plumbing is reusable; the paperwork isn't.
- **Someone owns the service.** It's small, but it's code outside Salesforce: logs, a key to rotate, a portal that changes its API. Starter's "no code" stops at Salesforce's edge.
- **No rate limiting on the public pages yet.** For production, "Meet me" needs a firewall rule and a CAPTCHA.

## What I'd tell a small business

- **Pick one place where the property is edited, and make everything else read from it.** Four back offices are four chances to forget.
- **Put the integration's state on the record.** "Error: energy rating missing" on the property beats a silent ad that never appeared.
- **Send only what changed.** A fingerprint of what the customer sees is cheaper than re-sending everything every night.
- **Keep images out of the CRM.** Storage on a cheap plan is for records, not photos.

## Next Friday

**27 Nov: website and payments for about €0.** The public site, the services an owner can buy online, and why checkout runs on Stripe when Salesforce has its own payments.

Does your agency still update the portals by hand, or does one system do it? I'd like to know how many back offices you log into on a Monday.

#Salesforce #StarterSuite #SmallBusiness #CRM #RealEstate #Integration #AWS

---

## Visuals

1. **Hero:** `architecture.png` (copy of `docs/architecture.png`). Optional: a W3-only diagram (Salesforce ↔ service ↔ portals / website / photos), same style as `../03-process/deal-flow.svg`.
2. **Portal Publications related list** on one property: Portal, Sync Status, Status, last error. Demo org `SSuiteRealEstate`, no usernames or org ids visible. NOT captured yet.
3. **"Meet me"**: GIF from the demo site: listing → Meet me → pick a time → confirmation; then the Event in the agent's calendar and the Lead with the property. NOT captured yet.
4. **The gate:** property with *Missing for Portals* not empty and the error on *Ready to Publish*. NOT captured yet.

## Facts to double-check before publishing

- **Connected Apps blocked on Starter:** taken from the 3 Nov post ("Logins go through an External Client App, because Connected Apps are blocked"). Re-check in the demo org (Setup → App Manager) before publishing.
- **"About 1,800 lines":** `wc -l integrations/listing-api/src/*.mjs` = 1,838 on 19 Nov.
- **"A few hundred calls a day":** estimate. 96 sync runs × 2–3 queries + writes only on change + Meet me. Check *API Requests, Last 24 Hours* in the demo org's System Overview.
- **Validation rule on Ready to Publish:** checked 19 Nov: `Cannot_Publish_Incomplete` blocks *Ready to Publish* and *Published* while *Missing for Portals* is not empty.
- **Remove branch:** checked 19 Nov in `sync.mjs` `planSync`: removes when the property status is not *Ready to Publish* / *Published*, or the portal is unticked.
- **Imovirtual state:** checked 19 Nov: `docs/setup/README.md` says dry run until the OLX partner app is approved; SSU-126 Blocked. Wording now says dry run.
- **Photos "about five cents a month":** `docs/costs.md` (≈ €0.05 for 1.5 GB).
- **"Portals want 6 to 30 photos":** 6 is the agency's own rule (onboarding), 30 is the Imovirtual payload cap in the README. Reword if a portal's spec says otherwise.
- **W4 topic and date:** series plan, Fri 27 Nov.
