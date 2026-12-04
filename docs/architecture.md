# Architecture

![Architecture](architecture.png)

## Pieces

| Piece | Where | Why there |
|---|---|---|
| Properties, deals, leads, calendar, checklist, Path | Salesforce Starter | Agents' daily tool. Point-and-click, no code. |
| Payment links | Stripe Payment Links (Pay Now where available) | Starter's Pay Now store isn't available in Portugal yet, so checkout runs on Stripe. Salesforce keeps the service, price and link. |
| Website | AWS CloudFront + private S3 | Starter has no public website builder for listings. Static site = fast, ~free. |
| Property photos | Private S3 bucket (`casa-douro-photos-…`), served by the same CloudFront at `/photos/*` | Starter has 1 GB of file storage, and portals need public image URLs. Salesforce keeps the checklist item; the images live next to the website. |
| Listing API | AWS Lambda (Node.js, no dependencies) | Starter can't run custom code (Apex). Talks to Salesforce over the REST API. |
| Sync schedule | AWS EventBridge (every 15 min) | Sends only ads marked Pending / changed / to remove. |
| Secrets | AWS SSM Parameter Store (SecureString) | JWT key, API key, feed token, portal credentials. Never in git. |
| Mediation contract e-signature (POC, not deployed) | altaFlow (airSlate), PDF archived in the photos bucket under `contracts/` | Starter has no e-signature. altaFlow pre-fills the contract, collects both signatures and calls a webhook when done; the Lambda files the signed PDF. Design: [e-signature.md](e-signature.md). |

## Data flows

1. **Visitor → website**: static pages; listings and services come from a snapshot exported at deploy time, refreshed live from `/public/*` (public fields only: no owner, address, commission or IDs).
2. **Meet me**: visitor picks a time → Lambda finds or creates the Lead, links the property, books an Event in the agent's calendar → visitor gets an `.ics` invite.
3. **Payments**: service buttons link to the payment link (Stripe, or Pay Now where available) stored in the service's *Display URL* field in Salesforce; Stripe returns buyers to `servicos.html?pago=1`.
4. **Portal sync**: editing a property marks its Portal Publications *Pending* (flow). Every 15 min the Lambda publishes / updates / removes ads and writes back status, URL, hash and errors.
5. **Feeds and leads**: feed portals pull `/feed/{portal}.xml`; portal webhooks and website forms create Leads linked to the property.
6. **Photos**: the agent creates an upload link for the owner (`POST /photos/link`, signed, valid 7 days). The owner's browser resizes each photo to 2048 px and re-encodes it as JPEG (EXIF/GPS removed), then uploads it straight to `incoming/<ref>/` with a presigned URL. The agent reviews and approves (`/photos/approve`): the Lambda strips metadata again, writes `photos/<ref>/01.jpg…` and `index.json`, clears the CloudFront cache and re-queues the property's portal ads. From then on the website, `/public/listings`, the XML feeds (`<images>`) and the Imovirtual payload use the photos. At 6 approved photos the onboarding item *At least 6 photos uploaded* is ticked. Unreviewed uploads expire after 30 days.

7. **Mediation contract (POC)**: the agent creates a Task *Send mediation contract* on the property. The 15-minute run starts an altaFlow flow pre-filled with the property and owner, and puts the agent's signing link on the Task. The agent signs first, then the owner (email invite). altaFlow's completion bot calls `/webhooks/altaflow`. The Lambda checks the flow with the altaFlow API, downloads the signed PDF, stores it in S3 `contracts/<ref>/`, attaches it as a File on the property, ticks *Mediation contract signed* and completes the Task. No new Salesforce fields. Details: [e-signature.md](e-signature.md).

## Security notes

- Lambda logs in with the JWT bearer flow through an **External Client App**, pre-authorised for one permission set only.
- The website bucket is private; only CloudFront can read it (Origin Access Control).
- The photos bucket is private too. CloudFront may read `photos/*` only, never `incoming/` (unreviewed uploads). Uploads need a link signed with an HMAC secret (SSM `photo-upload-secret`) that names one property and expires; each presigned URL is bound to the file's type and exact size (max 15 MB, JPEG/PNG/HEIC/WebP), and only JPEGs can be approved. The upload page is `noindex` and sends no referrer.
- Public endpoints (`/public/*`, `/meet`) expose public listing fields only; `/meet` has a honeypot and input limits. For production, add rate limiting (e.g. AWS WAF) and a CAPTCHA on Meet me.
- Admin endpoints (`/listings`, `/sync`, `/leads`) require the `x-api-key` header; feeds and webhooks require a token.
- E-signature (POC): `/webhooks/altaflow` needs its own token, and every call is confirmed against the altaFlow API before a document is filed. Signed contracts sit under `contracts/`, which CloudFront can't read. The owner's NIF and ID number exist only inside the signed PDF.
