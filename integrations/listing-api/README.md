# Casa Douro listing API

Small AWS Lambda between Salesforce Starter and the property portals. Starter can't run custom code, but its REST API works, so the integration lives here.

```
Salesforce (Product2 = properties, Asset = portal publications, Lead)
      ▲  REST API, JWT login (connected app "Casa Douro Listing API")
      │
AWS Lambda  casa-douro-listing-api   (eu-central-1, Function URL)
      │
      ├── Imovirtual   OLX Real Estate Partner API: publish + webhooks (needs OLX partner account)
      ├── Idealista    pulls  GET /feed/idealista.xml   (partner agreement with Idealista)
      ├── Casa SAPO    pulls  GET /feed/casa-sapo.xml
      ├── SUPERCASA    pulls  GET /feed/supercasa.xml
      └── Website      GET /listings  +  POST /leads
```

## Endpoints

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/health` | none | Liveness check |
| GET | `/listings?portal=Imovirtual` | `x-api-key` | Portal-ready properties as JSON |
| GET | `/listings/{id or CD-ref}` | `x-api-key` | One property, including what's missing for portals |
| GET | `/feed/{portal}.xml?token=…` | feed token | XML feed of ready properties for that portal |
| POST | `/publish` `{"property":"CD-2026-011","portal":"Imovirtual"}` | `x-api-key` | Publishes and creates/updates the Portal Publication (Asset) |
| POST | `/leads` `{"firstName","lastName","email","phone","message","listingRef"}` | `x-api-key` | Creates a Lead, linked to the property |
| POST | `/webhooks/{portal}?token=…` | feed token | Portal events: `{"type":"lead",…}` or `{"type":"status","listingRef","status","url","views"}` |

A property only goes out when `Missing for Portals` is empty (energy rating, price, area, address, 6+ photos, mediation contract, usage license).

## Deploy

One-time, in Salesforce: the metadata in `force-app` (connected app + `Listing API Integration` permission set) must be deployed and the permission set assigned to the API user.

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
- **Imovirtual publish:** runs in dry-run mode until `IMOVIRTUAL_API_URL` and the `imovirtual-token` secret are set. It returns the payload it *would* send. Map the payload to the OLX taxonomy during partner onboarding: <https://developer.olxgroup.com/docs/publishing-adverts>
- **Feed format:** generic. Each feed portal has its own XML spec; adapt `toXmlFeed` once you have it.
- **Webhooks:** map each portal's real payload to the normalised shape in `handleWebhook`.

## Cost

Lambda + Function URL + SSM standard parameters + CloudWatch logs (14 days). For a demo this stays inside the AWS free tier.

## Remove

```sh
aws cloudformation delete-stack --stack-name casa-douro-listing-api --region eu-central-1
aws ssm delete-parameters --region eu-central-1 --names /casa-douro/listing-api/sf-private-key /casa-douro/listing-api/api-key /casa-douro/listing-api/feed-token /casa-douro/listing-api/imovirtual-token
```
