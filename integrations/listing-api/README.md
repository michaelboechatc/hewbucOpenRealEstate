# Casa Douro listing API

Small AWS Lambda between Salesforce Starter and the property portals. Starter can't run custom code, but its REST API works, so the integration lives here.

```
Salesforce (Asset = properties, child Assets = portal publications, Product2 = property types, Lead)
      ▲  REST API, JWT login (External Client App "Casa Douro Listing API")
      │
AWS Lambda  casa-douro-listing-api   (eu-central-1, Function URL)
      │
      ├── Imovirtual   OLX Real Estate Partner API: OAuth connect, publish, signed webhooks (needs OLX approval)
      ├── Idealista    pulls  GET /feed/idealista.xml   (partner agreement with Idealista)
      ├── Casa SAPO    pulls  GET /feed/casa-sapo.xml
      ├── SUPERCASA    pulls  GET /feed/supercasa.xml
      ├── Website      GET /public/*, Meet me (GET/POST /meet)
      └── Stripe       nothing to call: payment links live on the service's Display URL
```

## Endpoints

Full table with auth for each route: [docs/setup/URLS.md](../../docs/setup/URLS.md#api-endpoints). In short:

- **Public:** `/health`, `/public/listings`, `/public/services`, `/meet`, `/meet/button.js`
- **Feed token:** `/feed/{portal}.xml`, `/webhooks/{portal}`, `/oauth/imovirtual/start`
- **Signed by OLX:** `/webhooks/olx`, `/oauth/imovirtual/callback`
- **`x-api-key`:** `/listings`, `/listings/{id}`, `/sync/plan`, `/sync`, `/publish`, `/leads`

A property only goes out when `Missing for Portals` is empty (energy rating, price, area, address, 6+ photos, mediation contract, usage license).

## Deploy

One-time, in Salesforce: deploy `force-app` (External Client App + `Listing API Integration` permission set), assign the permission set to the API user, and pre-authorize it in the app's Policies. Step by step: [docs/setup/README.md](../../docs/setup/README.md). Every secret: [docs/setup/KEYS.md](../../docs/setup/KEYS.md).

```sh
SF_USERNAME=<salesforce username> ./deploy.sh
```

The script uses AWS profile `default` and region `eu-central-1` by default (`AWS_PROFILE=` / `REGION=` override them).

The private key for the Salesforce login stays in `~/.config/casa-douro-listing-api/` and in SSM Parameter Store. It's never in git.

## Try it

```sh
URL=<API URL printed by deploy.sh>
KEY=$(aws ssm get-parameter --with-decryption --name /casa-douro/listing-api/api-key --query Parameter.Value --output text --region eu-central-1)

curl -s "$URL/listings" -H "x-api-key: $KEY"
curl -s -X POST "$URL/publish" -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"property":"CD-2026-022","portal":"Imovirtual"}'
```

## What's real and what's a stub

- **Real:** Salesforce login, listings, the XML feed, lead intake, Portal Publication upserts, and webhook handling in the normalised format above.
- **Imovirtual publish:** dry run until `imovirtual-credentials` holds `clientId`, `clientSecret` and `apiKey` (`./set-secret.sh imovirtual-credentials`) and the agency account is connected (`node olx-demo.mjs connect`). Category and attribute URNs come from the live Imovirtual taxonomy (`GET /taxonomy/v1/categories/partner/urn:site:imovirtualcom`). Once connected, ads change only through `/olx/adverts/…` unless the credentials set `"autoSync": true`.
- **OLX approval demo:** `node integrations/listing-api/olx-demo.mjs all CD-2026-028` runs publish → get → update → deactivate → activate → delete on one test advert, and prints each request, response and webhook notification for the screenshots.
- **OLX test account:** test mode is on unless the credentials JSON has `"testMode": false`. It follows the [OLX test-account rules](https://developer.olxgroup.com/docs/test-account): titles start with `[qatest-mercury]`, the description is OLX's standard test text, and the sync never keeps more than 5 active Imovirtual adverts. Deactivate test ads when a test is done. Keep the test account login in your own secret store (this kit uses SSM `/casa-douro/listing-api/imovirtual-test-account`, which the Lambda never reads), not in git.
- **Feed format:** generic. Each feed portal has its own XML spec; adapt `toXmlFeed` once you have it.
- **Webhooks:** map each portal's real payload to the normalised shape in `handleWebhook`.

## Cost

Lambda + Function URL + SSM standard parameters + CloudWatch logs (14 days). For a demo this stays inside the AWS free tier.

## Remove

```sh
aws cloudformation delete-stack --stack-name casa-douro-listing-api --region eu-central-1
aws ssm delete-parameters --region eu-central-1 --names $(aws ssm get-parameters-by-path --region eu-central-1 --path /casa-douro/listing-api --query 'Parameters[].Name' --output text)
```
