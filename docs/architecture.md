# Architecture

![Architecture](architecture.png)

## Pieces

| Piece | Where | Why there |
|---|---|---|
| Properties, deals, leads, calendar, checklist, Path | Salesforce Starter | Agents' daily tool. Point-and-click, no code. |
| Payment links | Stripe Payment Links (Pay Now where available) | Starter's Pay Now store isn't available in Portugal yet, so checkout runs on Stripe. Salesforce keeps the service, price and link. |
| Website | AWS CloudFront + private S3 | Starter has no public website builder for listings. Static site = fast, ~free. |
| Listing API | AWS Lambda (Node.js, no dependencies) | Starter can't run custom code (Apex). Talks to Salesforce over the REST API. |
| Sync schedule | AWS EventBridge (every 15 min) | Sends only ads marked Pending / changed / to remove. |
| Secrets | AWS SSM Parameter Store (SecureString) | JWT key, API key, feed token, portal credentials. Never in git. |

## Data flows

1. **Visitor → website**: static pages; listings and services come from a snapshot exported at deploy time, refreshed live from `/public/*` (public fields only: no owner, address, commission or IDs).
2. **Meet me**: visitor picks a time → Lambda finds or creates the Lead, links the property, books an Event in the agent's calendar → visitor gets an `.ics` invite.
3. **Payments**: service buttons link to the payment link (Stripe, or Pay Now where available) stored in the service's *Display URL* field in Salesforce; Stripe returns buyers to `servicos.html?pago=1`.
4. **Portal sync**: editing a property marks its Portal Publications *Pending* (flow). Every 15 min the Lambda publishes / updates / removes ads and writes back status, URL, hash and errors.
5. **Feeds and leads**: feed portals pull `/feed/{portal}.xml`; portal webhooks and website forms create Leads linked to the property.

## Security notes

- Lambda logs in with the JWT bearer flow through an **External Client App**, pre-authorised for one permission set only.
- The website bucket is private; only CloudFront can read it (Origin Access Control).
- Public endpoints (`/public/*`, `/meet`) expose public listing fields only; `/meet` has a honeypot and input limits. For production, add rate limiting (e.g. AWS WAF) and a CAPTCHA on Meet me.
- Admin endpoints (`/listings`, `/sync`, `/leads`) require the `x-api-key` header; feeds and webhooks require a token.
