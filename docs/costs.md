# Estimated running costs

Scenario: **5-agent agency**, ~150 active listings max, ~5,000 website visits/month, 20 paid services/month.
Prices checked October 2026 where marked ✓; others are estimates. Always confirm on the vendors' price pages before quoting a client.

## Monthly

| Item | What | Estimate / month |
|---|---|---|
| Salesforce Starter Suite | 5 users × €25 (listed at $25 / €25 per user, monthly billing possible) ✓¹ | **€125** |
| Stripe transaction fees | 20 services × ~€200 avg = €4,000; Stripe's standard EEA card rate is about 1.5% + €0.25 (check stripe.com/pt/pricing; MB WAY and Multibanco differ) | **~€65** (pay-as-you-go, only when you sell) |
| AWS Lambda | ~3,000 sync runs + ~20,000 API calls | **€0** (inside the always-free 1M requests / 400k GB-s) |
| AWS CloudFront | ~5 GB transfer, ~100k requests | **€0** (inside the always-free 1 TB / 10M requests) |
| AWS S3 | < 1 GB | **< €0.05** |
| AWS S3 property photos | 150 listings × ~20 photos × ~0.5 MB ≈ 1.5 GB (Standard, ~€0.024/GB-month) + requests; delivery through CloudFront (free tier above) | **≈ €0.05** |
| CloudFront invalidations | 1 per photo approval / removal; first 1,000 paths a month free | **€0** |
| SSM Parameter Store | 9 standard parameters | **€0** |
| EventBridge schedule | 1 rule | **€0** |
| CloudWatch Logs | a few MB, 14-day retention | **< €0.50** |
| **Total (excl. transaction fees)** | | **≈ €126** |

## Optional: e-signature with altaFlow

For the mediation contract, and later the CPCV and the lease (see [e-signature.md](e-signature.md)). Same scenario: ~10 contracts a month. Both options start the same way: a "Send contract" button creates a Task in Salesforce. They differ in how the signed PDF gets back.

### Option 1: Standard plan + AI automation (recommended for this scenario)

The agent sends the contract from the altaFlow template. altaFlow e-mails the signed PDF. An AI automation reads the agency inbox, matches the PDF to the property, attaches it as a File, ticks *Mediation contract signed* and closes the Task. Anything it can't match stays on the Task for the agent. **Not built yet.**

| Item | What | Estimate / month |
|---|---|---|
| altaFlow Standard | ~10 contracts × **$1.40 per document** (list price, pay per document sent, unlimited users) ✓³ | **≈ €12** ($14) |
| AI automation | one model call per signed PDF to read and match it, ~10 a month | **< €1** (estimate) |
| S3 signed contracts | ~10 × ~0.5 MB a month, kept 10 years (≈ 60 MB after 10 years) | **€0** |
| Salesforce Files | ~5 MB a year of Starter's 1 GB file storage | **€0** |
| **Total** | | **≈ €13** |

No API on this route, so nothing depends on altaFlow's Enterprise tier. Confirm that Standard includes the "e-mail the signed PDF" step.

### Option 2: Enterprise plan, fully integrated

The Lambda starts the contract through the altaFlow API, pre-filled from Salesforce. Landlord and tenant (or seller and buyer) each approve the terms, then sign, in one flow. The completion webhook brings the PDF back: File on the record, checklist ticked, Task closed. **Built for the mediation contract and unit-tested, not deployed**. Approval steps and the lease/CPCV flow are not built.

| Item | What | Estimate / month |
|---|---|---|
| altaFlow Enterprise | API access, "Pre-fill via API" and "Send webhook on documents completion" bots, approval steps | **Contact sales** (custom, volume-based) ✓³ |
| S3, Lambda, webhooks, Salesforce Files | ~20 extra calls a month, same storage as above | **€0** |
| **Total** | | **quote pending** |

Ask sales for a small-volume quote (~10 contracts a month, 2–3 signers each, EU data residency, a test workspace). For the agency, Enterprise has to beat ≈ €13 a month plus the agent time Option 1 still costs.

## Yearly / one-off

| Item | Estimate |
|---|---|
| Domain (e.g. `casadouro.pt`) | €15–25 / year |
| Route 53 hosted zone (if DNS on AWS) | ~€6 / year |
| TLS certificate (ACM) | €0 |
| Portal subscriptions (Idealista, Imovirtual, Casa SAPO, SUPERCASA) | **Not included.** Agencies pay each portal separately, usually by number of ads. Ask each portal. |
| Setup | ~15 minutes to deploy this repo; a day or two to adapt it to a real agency |

## For comparison

| Option | 5 users / month |
|---|---|
| Starter Suite (this repo) | €125 + ~€0–2 AWS (+ ≈ €13 with altaFlow Standard e-signature; Enterprise: quote) |
| Pro Suite (more fields, objects, automation, AppExchange) | €500 (listed at $100 / user, billed annually) ✓¹ |

Starter is capped at 10 users ✓¹. Past that, or when the 25-fields-per-object limit starts to hurt, Pro Suite is the next step.

## What would increase AWS costs

Nothing here grows fast. It only becomes noticeable with tens of thousands of daily visitors (CloudFront beyond the free tier is roughly €0.085/GB in Europe) or if you add paid services such as a WAF (~€5+/month) or a custom domain with Route 53.

---

¹ Third-party 2026 pricing guides, e.g. [zeeg.me](https://zeeg.me/en/blog/post/salesforce-small-business-pricing), [tech.co](https://tech.co/crm-software/salesforce-pricing-how-much-does-salesforce-cost); Salesforce SMB pricing: <https://www.salesforce.com/small-business/pricing/>
² Salesforce Starter page ("commerce functionality … subject to transaction fees"): <https://www.salesforce.com/ca/small-business/starter/>
³ altaFlow pricing page, checked 13 Nov 2026: Standard "from $1.40 per document"; Advanced and Enterprise "contact sales": <https://altaflow.com/pricing>
AWS free-tier figures from AWS's published always-free tier; verify with the [AWS Pricing Calculator](https://calculator.aws/).

Note: Salesforce Pay Now (Commerce) is included in Starter but showed "Commerce Stores are currently not available in your country or region" for a Portugal org (October 2026), so this kit uses Stripe Payment Links stored on the service's Display URL.
