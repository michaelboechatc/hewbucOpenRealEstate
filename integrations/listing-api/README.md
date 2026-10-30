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
      ├── Website      GET /public/*, Meet me (GET/POST /meet), photo upload (/photos/*)
      ├── S3 photos    casa-douro-photos-<account>-<region>: incoming/ (owner uploads) → photos/ (served by CloudFront)
      └── Stripe       nothing to call: payment links live on the service's Display URL
```

## Endpoints

Full table with auth for each route: [docs/setup/URLS.md](../../docs/setup/URLS.md#api-endpoints). In short:

- **Public:** `/health`, `/public/listings`, `/public/services`, `/meet`, `/meet/button.js`
- **Upload token** (link from `/photos/link`): `/photos/session`, `/photos/upload-url`
- **Feed token:** `/feed/{portal}.xml`, `/webhooks/{portal}`, `/oauth/imovirtual/start`
- **Signed by OLX:** `/webhooks/olx`, `/oauth/imovirtual/callback`
- **`x-api-key`:** `/listings`, `/listings/{id}`, `/sync/plan`, `/sync`, `/publish`, `/leads`, `/photos/link`, `/photos/incoming`, `/photos/approve`, `/photos/remove`

### Photos

`src/photos.mjs`. The agent sends the owner a link, the owner uploads from the phone, the agent approves, the photos go live:

```sh
node scripts/photos/photos.mjs link    CD-2026-019        # → https://<site>/upload.html?ref=CD-2026-019&t=…  (7 days)
node scripts/photos/photos.mjs list    CD-2026-019        # uploads waiting, with 1-hour preview links
node scripts/photos/photos.mjs approve CD-2026-019 --all  # or: approve CD-2026-019 <key> <key> … --cover <key>
node scripts/photos/photos.mjs remove  CD-2026-019 03.jpg # unpublish; "discard" deletes uploads you won't use
```

- **Upload link:** `upload.html?ref=<ref>&t=<expiry>.<HMAC-SHA256>`, signed with SSM `photo-upload-secret`. Only for that property, until it expires.
- **Upload:** the page (`site/public/assets/upload.js`) redraws each photo on a canvas (max 2048 px, JPEG): EXIF, including GPS, never leaves the phone. Then it asks `POST /photos/upload-url` for presigned PUT URLs, each bound to the file's type and exact size, and uploads straight to `incoming/<ref>/<uuid>.jpg`. The Lambda never handles the image bytes on upload. Unreviewed uploads expire after 30 days (bucket lifecycle).
- **Approve:** `POST /photos/approve` takes JPEGs only, strips metadata again (APP1/APP13… segments, pixels untouched), writes `photos/<ref>/NN.jpg` and `photos/<ref>/index.json` (`{ref, cover, photos:[{name}], updatedAt}`), deletes the approved uploads and clears `/photos/<ref>/*` in CloudFront.
- **Salesforce:** after every approve / remove the property's portal ads are marked *Pending* (what the property-edit flow does), so the next sync re-sends them with the photos. With 6 or more photos the Lambda adds *At least 6 photos uploaded* to *Onboarding Checks* (only that value). It never unticks it: on a published property that would break the `Cannot_Publish_Incomplete` rule. The response tells the agent when fewer than 6 are left.
- **Where photos show up:** website cards and gallery (fallback: the drawn illustration), `/public/listings` (`cover`, `photos`), XML feeds (`<images><image id="1" cover="true"><url>…</url></image>…`), Imovirtual payload `images` (up to 30; the two test images until a property has photos; test-mode rules unchanged).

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

Lambda + Function URL + SSM standard parameters + CloudWatch logs (14 days) + S3 for photos (cents a month, see [docs/costs.md](../../docs/costs.md)). For a demo this stays inside the AWS free tier.

## Remove

```sh
aws cloudformation delete-stack --stack-name casa-douro-listing-api --region eu-central-1
# the photos bucket is kept (DeletionPolicy: Retain); empty and delete it yourself:
aws s3 rb s3://casa-douro-photos-<account>-eu-central-1 --force --region eu-central-1
aws ssm delete-parameters --region eu-central-1 --names $(aws ssm get-parameters-by-path --region eu-central-1 --path /casa-douro/listing-api --query 'Parameters[].Name' --output text)
```
