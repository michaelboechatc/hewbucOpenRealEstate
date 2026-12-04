# URLs and support documentation

`<API URL>` is the Lambda Function URL that `integrations/listing-api/deploy.sh` prints, for example `https://xxxx.lambda-url.eu-central-1.on.aws`. `<SITE>` is the CloudFront URL that `site/deploy.sh` prints.

## Demo instance

| What | URL |
|---|---|
| Agency website | `<SITE>` (the CloudFront URL printed by `site/deploy.sh`) |
| Listings / services pages | `/imoveis.html`, `/imovel.html?ref=CD-2026-028`, `/servicos.html` |
| Owner photo upload | `/upload.html?ref=…&t=…` (only with a link from `POST /photos/link`; not indexed) |

The demo runs on fictional data. Its API isn't meant for public use.

## API endpoints

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/health` | none | Liveness check |
| GET | `/public/listings` | none | Published properties, public fields only (website) |
| GET | `/public/services` | none | Agency services with price and payment link (website) |
| GET | `/meet?listing=CD-…` | none | "Meet me" page: the visitor picks a time and phone / video |
| GET | `/meet/button.js` | none | Embeddable Meet me button: `<script src="<API URL>/meet/button.js" data-listing="CD-…"></script>` |
| POST | `/meet` | none (honeypot + limits) | Creates or finds the Lead, books an Event for the lead owner, returns an `.ics` invite |
| GET | `/feed/{portal}.xml?token=…` | feed token | XML feed for `idealista`, `casa-sapo`, `supercasa`, `website` |
| POST | `/webhooks/{portal}?token=…` | feed token | Generic portal events: `{"type":"lead",…}` or `{"type":"status","listingRef","status","url","views"}` |
| POST | `/webhooks/olx` | `x-signature` (HMAC-SHA1) | OLX notifications; answers at once, processes in the background |
| GET | `/oauth/imovirtual/start?token=…` | feed token | Sends you to Imovirtual to connect the agency account |
| GET | `/oauth/imovirtual/callback` | OLX `state` | OLX returns here; the code is exchanged for tokens and saved |
| GET | `/olx/adverts` | `x-api-key` | Imovirtual adverts on the connected account (OLX `GET /advert/v1/meta`) |
| GET | `/olx/adverts/{ref}` | `x-api-key` | One advert: OLX metadata + its Portal Publication. `{ref}` = `CD-…` or OLX uuid |
| POST | `/olx/adverts/{ref}/preview` | `x-api-key` | The payload that would be sent (works before connecting) |
| POST | `/olx/adverts/{ref}/publish` · `/update` · `/deactivate` · `/activate` | `x-api-key` | OLX `POST`, `PUT`, deactivate, activate. Results arrive by webhook |
| DELETE | `/olx/adverts/{ref}` | `x-api-key` | OLX `DELETE /advert/v1/{uuid}` |
| GET | `/photos/session?ref=…&t=…` | upload token | Owner's upload page: is the link valid, property title, limits |
| POST | `/photos/upload-url` `{"ref","t","files":[{"name","type","size"}]}` | upload token | Presigned S3 PUT URLs (JPEG/PNG/HEIC/WebP, ≤ 15 MB, ≤ 40 per request) into `incoming/<ref>/` |
| POST | `/photos/link` `{"ref","days"}` | `x-api-key` | Upload link for the owner: `<SITE>/upload.html?ref=…&t=…` (default 7 days, max 30) |
| GET | `/photos/incoming?ref=…` | `x-api-key` | Uploads waiting for review (1-hour preview links) and the published photos |
| POST | `/photos/approve` `{"ref","keys":[…],"cover"}` | `x-api-key` | Publish these uploads in this order as `photos/<ref>/NN.jpg` (metadata stripped), update `index.json`, re-queue ads |
| POST | `/photos/remove` `{"ref","names":[…],"incoming":[…]}` | `x-api-key` | Unpublish photos and / or discard uploads |
| GET | `<SITE>/photos/<ref>/index.json`, `<SITE>/photos/<ref>/NN.jpg` | none (CloudFront) | Approved photos and their order / cover |
| GET | `/listings[?portal=…]` | `x-api-key` | Portal-ready properties |
| GET | `/listings/{Id or CD-ref}` | `x-api-key` | One property, including what's missing for portals |
| GET | `/sync/plan` | `x-api-key` | What the next sync would do (nothing is sent) |
| POST | `/sync` `[{"property":…}]` | `x-api-key` | Run the sync now (all, or one property) |
| POST | `/publish` `{"property":…}` | `x-api-key` | Same as `/sync` for one property |
| POST | `/leads` | `x-api-key` | Create a Lead (`firstName`, `lastName`, `email`/`phone`, `message`, `listingRef`) |

The scheduled sync runs every 15 minutes (EventBridge, `SyncRate` parameter).

## URLs you register with third parties

| Where | Field | Value |
|---|---|---|
| OLX Developer Hub, your app | Url | `<SITE>` |
| | Authentication callback url | `<API URL>/oauth/imovirtual/callback` |
| | Notification callback url | `<API URL>/webhooks/olx` |
| Stripe, each payment link | After payment → redirect | `<SITE>/servicos.html?pago=1` |
| Idealista / Casa SAPO / SUPERCASA feed agreement | Feed URL | `<API URL>/feed/<portal>.xml?token=<feed token>` |

## Consoles

| Service | URL |
|---|---|
| Salesforce Setup → External Client App Manager | `https://<your-domain>.my.salesforce.com/lightning/setup/ManageExternalClientApplication/home` (or Setup → Quick Find "External Client App") |
| AWS CloudFormation (eu-central-1) | <https://eu-central-1.console.aws.amazon.com/cloudformation/home?region=eu-central-1> |
| AWS SSM Parameter Store | <https://eu-central-1.console.aws.amazon.com/systems-manager/parameters?region=eu-central-1> |
| AWS Lambda logs | <https://eu-central-1.console.aws.amazon.com/cloudwatch/home?region=eu-central-1#logsV2:log-groups> |
| Stripe dashboard | <https://dashboard.stripe.com> |
| OLX Developer Hub | <https://developer.olxgroup.com> |

## Support documentation

### Salesforce

| Topic | Link |
|---|---|
| Starter Suite and pricing | <https://www.salesforce.com/small-business/pricing/> |
| Salesforce CLI | <https://developer.salesforce.com/tools/salesforcecli> |
| External Client Apps | <https://help.salesforce.com/s/articleView?id=sf.external_client_apps.htm> |
| OAuth 2.0 JWT bearer flow | <https://help.salesforce.com/s/articleView?id=sf.remoteaccess_oauth_jwt_flow.htm> |
| REST API developer guide | <https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/> |
| Metadata API developer guide | <https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/> |
| Screen flows | <https://help.salesforce.com/s/articleView?id=sf.flow_build.htm> |
| Path (guidance for success) | <https://help.salesforce.com/s/articleView?id=sf.path_overview.htm> |

### AWS

| Topic | Link |
|---|---|
| AWS CLI install | <https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html> |
| Lambda Function URLs | <https://docs.aws.amazon.com/lambda/latest/dg/urls-configuration.html> |
| SSM Parameter Store | <https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-parameter-store.html> |
| EventBridge scheduled rules | <https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-create-rule-schedule.html> |
| CloudFront + private S3 (Origin Access Control) | <https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html> |
| AWS free tier / pricing calculator | <https://aws.amazon.com/free/> · <https://calculator.aws/> |

### Stripe

| Topic | Link |
|---|---|
| Payment Links | <https://docs.stripe.com/payment-links> |
| After-payment redirect | <https://docs.stripe.com/payment-links/post-payment> |
| Test cards | <https://docs.stripe.com/testing> |
| MB WAY / Multibanco | <https://docs.stripe.com/payments/mb-way> · <https://docs.stripe.com/payments/multibanco> |
| Pricing (Portugal) | <https://stripe.com/pt/pricing> |

### OLX Group / Imovirtual

| Topic | Link |
|---|---|
| Developer docs (start here) | <https://developer.olxgroup.com/docs> |
| Authorization flow (OAuth code → tokens) | <https://developer.olxgroup.com/docs/authorization-flow> |
| Token endpoint reference | <https://developer.olxgroup.com/reference/request-oauth-token> |
| Publishing adverts | <https://developer.olxgroup.com/docs/publishing-adverts> |
| Create advert reference | <https://developer.olxgroup.com/reference/create-advert> |
| Activate / deactivate | <https://developer.olxgroup.com/docs/activate-deactivate-adverts> |
| Taxonomy (categories and attribute URNs) | <https://developer.olxgroup.com/docs/taxonomies-overview> |
| Webhooks (signature, retries, 2 s limit) | <https://developer.olxgroup.com/docs/webhooks> |
| Publish Advert / Advert Lifecycle events | <https://developer.olxgroup.com/docs/publish-advert> · <https://developer.olxgroup.com/docs/advert-lifecycle> |
| Test account rules | <https://developer.olxgroup.com/docs/test-account> |

### Portugal (real estate rules referenced by the checklist)

| Topic | Link |
|---|---|
| Energy certificates (SCE / ADENE) | <https://www.sce.pt> |
| Mediation licence (AMI) and AML duties for agencies: IMPIC | <https://www.impic.pt> |
| Tax (IMT, stamp duty, lease registration): Portal das Finanças | <https://www.portaldasfinancas.gov.pt> |

The checklists are a starting point, not legal advice. Check current rules with a lawyer or IMPIC.
