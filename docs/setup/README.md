# Implementation guide

How to rebuild the Casa Douro kit in your own Salesforce Starter org and AWS account, from zero to a working agency: CRM, portal sync, Meet me, website and online payments.

- **Time:** about 1 hour for everything, or 15 minutes for the Salesforce part alone.
- **Order matters:** each part needs the one before it.
- **Keys:** [KEYS.md](KEYS.md) lists every key and secret: what it is, where you get it and where it's stored.
- **Links:** [URLS.md](URLS.md) lists the API endpoints, consoles and vendor documentation.

| Step | Part | Needs | Time |
|---|---|---|---|
| 1 | [Salesforce org](#1-salesforce-org) | Starter Suite org (trial works), Salesforce CLI | 15 min |
| 2 | [Listing API on AWS](#2-listing-api-on-aws) | AWS account, AWS CLI, step 1 | 15 min |
| 3 | [Website](#3-website) | Step 2 | 5 min |
| 3b | [Property photos](#3b-property-photos) | Steps 2 and 3 | 5 min |
| 4 | [Online payments (Stripe)](#4-online-payments-stripe) | Stripe account (sandbox is fine) | 20 min |
| 5 | [Imovirtual (OLX)](#5-imovirtual-olx) | OLX partner approval (takes days) | 15 min + waiting |
| 6 | [Check everything](#6-check-everything) | | 5 min |

You can stop after any step. The Salesforce part works on its own. Without step 4, the services page shows "Pedir este serviço" (opens Meet me) instead of "Pagar agora". Without step 5, Imovirtual runs in dry-run mode.

---

## 0. Install the tools

| Tool | Check | Install |
|---|---|---|
| Salesforce CLI | `sf --version` | <https://developer.salesforce.com/tools/salesforcecli> |
| Node.js 20+ | `node --version` | <https://nodejs.org> |
| Python 3.10+ | `python3 --version` | only to regenerate metadata |
| AWS CLI v2 | `aws --version` | <https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html> |
| OpenSSL | `openssl version` | preinstalled on macOS / Linux |

```sh
git clone https://github.com/michaelboechatc/hewbucOpenRealEstate.git && cd hewbucOpenRealEstate
```

> **Use a fresh trial.** Deploying replaces the Opportunity stages and Lead Sources with the real estate ones.

---

## 1. Salesforce org

```sh
# 1. Log in (pick any alias; this guide uses starter-demo)
sf org login web --alias starter-demo

# 2. Create the login key pair and put your email + certificate into the External Client App
CONTACT_EMAIL=you@example.com ./scripts/setup/configure-login.sh

# 3. Deploy fields, flows, path, layouts, validation rules, permission sets, External Client App
sf project deploy start -o starter-demo -d force-app

# 4. Give your user access
sf org assign permset -o starter-demo -n Real_Estate_Agent -n Listing_API_Integration

# 4b. Activate the flows (production orgs, trials included, deploy them inactive)
node scripts/setup/activate-flows.mjs --org starter-demo

# 5. Load the demo data (safe to re-run; skips what's already there)
node scripts/seed/seed.mjs --org starter-demo
```

Then, in **Setup → External Client App Manager → Casa Douro Listing API**:

1. **Policies → Edit**
   - Permitted Users: *Admin approved users are pre-authorized*
   - Add the permission set **Listing API Integration**
   - Save
2. **Settings → OAuth Settings → Consumer Key and Secret**: verify with the emailed code and copy the **Consumer Key** (starts with `3MVG`). You'll need it in step 2. You don't need the secret.

**Check:** open a property (App Launcher → Assets). *Missing for Portals* should list what's missing. Click **Onboarding Checklist** on a property, and **Verification Checklist** on a deal.

<details><summary>If the deploy fails</summary>

| Error | Fix |
|---|---|
| `Cannot assign permission set ... External Client App` | Run step 2 (`configure-login.sh`) before deploying; the certificate placeholder isn't valid. |
| Field limit reached | Starter allows 25 custom fields per object. Delete unused custom fields, then **erase** them (Object Manager → object → Fields & Relationships → Deleted Fields → Erase): deleted fields keep counting until erased. Or remove some from `scripts/build/generate_metadata.py` and regenerate. |
| Onboarding / Verification Checklist button does nothing, or property status doesn't change | Flows are inactive. Run `node scripts/setup/activate-flows.mjs --org starter-demo`. |
| Deploy stuck "Pending" | A system install may be running in a new trial. Wait 10–20 minutes and retry. |

</details>

---

## 2. Listing API on AWS

The Lambda logs in to Salesforce with the key from step 1, runs the portal sync every 15 minutes, serves XML feeds, Meet me and the website data.

```sh
# Your Salesforce username (sf org display -o starter-demo shows it)
SF_USERNAME=you@yourorg.com ./integrations/listing-api/deploy.sh
```

The script:
- creates an S3 bucket for the code (`casa-douro-artifacts-<account>-<region>`)
- creates the secrets in SSM Parameter Store, but only the ones that are missing, so it never overwrites anything
- deploys the CloudFormation stack `casa-douro-listing-api`: Lambda, Function URL, 15-minute schedule, logs
- prints the **API URL**

It uses AWS profile `default` and region `eu-central-1`. Override them with `AWS_PROFILE=… REGION=…`. Agency name, AMI licence, email and phone are parameters in `integrations/listing-api/template.yaml` (the defaults are the demo agency).

Now save the Consumer Key from step 1. **Pass only the name**, then paste the key at the hidden prompt:

```sh
./integrations/listing-api/set-secret.sh sf-client-id
```

**Check:**

```sh
API=<API URL printed by deploy.sh>
curl -s "$API/health"                       # {"ok":true}
curl -s "$API/public/listings" | head -c 300 # JSON from Salesforce (not an error)
```

`invalid_client_id` means the Consumer Key isn't saved, or isn't active yet (a new key can take 2–10 minutes). `user hasn't approved this consumer` or `user is not admin approved to access this app` means the Policies step in 1 wasn't done. Redeploying `force-app` resets those Policies, so repeat that step after every full deploy.

---

## 3. Website

```sh
SF_ORG=starter-demo ./site/deploy.sh
```

This exports the public listings and services from Salesforce into `site/public/data/`, points the site at the API from step 2, deploys the stack `casa-douro-site` (private S3 bucket + CloudFront) and prints the site URL. The first deploy takes 5–10 minutes because CloudFront is slow to create.

The site also refreshes data live from the API, so new listings appear without a redeploy. Redeploy after changing the HTML or CSS.

Only public fields leave Salesforce: no owner, address, commission or mediation data. See `integrations/listing-api/src/public.mjs`.

**Check:** open the site URL. You should see the home page, listings with filters and property pages with Meet me. The services page shows "Pedir este serviço" until step 4.

---

## 3b. Property photos

Owners send photos from their phone with a private link; you approve them; they go to the website, the feeds and Imovirtual. The photos bucket (`casa-douro-photos-<account>-<region>`) is created by step 2, and step 3 connects it to CloudFront at `/photos/*`.

> **Order on a fresh install:** step 2, step 3, then run step 2's `deploy.sh` **once more**, so the API knows the website URL (for the links) and its CloudFront distribution (to clear the photo cache).

1. **Send the owner a link** (valid 7 days; pass a number of days to change it, max 30):

   ```sh
   node scripts/photos/photos.mjs link CD-2026-019
   ```

   Send the printed `https://<site>/upload.html?ref=…&t=…` by SMS, WhatsApp or email. The owner opens it on the phone, picks photos and taps *Enviar fotos*. Photos are resized to 2048 px and GPS / camera data are removed on the phone before they're sent. An expired link shows "Este link expirou": send a new one.
2. **Review:**

   ```sh
   node scripts/photos/photos.mjs list CD-2026-019
   ```

   Each upload has a preview link (valid 1 hour). Nothing is public yet.
3. **Approve**, in the order they should appear (the first, or `--cover`, is the main photo):

   ```sh
   node scripts/photos/photos.mjs approve CD-2026-019 --all
   node scripts/photos/photos.mjs approve CD-2026-019 3f2c….jpg 9a1b….jpg --cover 9a1b….jpg
   ```

   The photos are live at once in `/public/listings` and on CloudFront; visitors' browsers pick them up within 5 minutes (API cache), feed portals on their next pull. The property's portal ads are re-queued, so the next 15-minute sync re-sends them. At 6 photos, *At least 6 photos uploaded* is ticked on the property's onboarding checklist.
4. **Remove** a published photo with `photos.mjs remove CD-2026-019 03.jpg`; delete uploads you won't use with `photos.mjs discard CD-2026-019 <key>` (they'd expire after 30 days anyway). Removing photos never unticks the checklist item; untick it yourself if the property drops below 6.

The same actions are API endpoints (`/photos/link`, `/photos/incoming`, `/photos/approve`, `/photos/remove`, all with `x-api-key`), listed in [URLS.md](URLS.md#api-endpoints).

**Check:** `node scripts/photos/photos.mjs link <a draft property>`, open the link, upload a photo, `list`, `approve --all`, then open `<site>/photos/<ref>/01.jpg`. `remove` it again when done.

---

## 4. Online payments (Stripe)

Starter includes a Commerce **Pay Now** store, but in a Portugal org it reports *"Commerce Stores are currently not available in your country or region"*. So this kit uses **Stripe Payment Links**. Salesforce still holds each service's price and link; the website just reads them.

If Pay Now works in your country, you can use a Pay Now link instead: paste it in the same field.

In the [Stripe dashboard](https://dashboard.stripe.com) (start in **sandbox / test mode**):

1. **Settings → Business:** public business name.
2. **Settings → Branding:** logo `brand/logo-mark-512.png`, brand colour `#7A2E2E`, accent `#C9A24B`.
3. **Settings → Payment methods:** turn on Cards, MB WAY and Multibanco (and Apple Pay / Google Pay).
4. **Product catalogue → Add product,** once per service in `series/01-real-estate/data/04-services.csv`: same name, one-off price in EUR.
5. **Payment Links → New,** one per product:
   - Untick *Collect tax automatically* (prices already include VAT).
   - Tick *Collect customer names*, *Collect customer addresses* and *Require customers to provide a phone number*.
   - Under *Advanced options*, tick *Allow business customers to provide tax IDs* (so buyers can add their NIF).
   - **After payment** tab: *Don't show confirmation page*, and redirect to `https://<your site>/servicos.html?pago=1`.
6. Copy each link (`https://buy.stripe.com/...`) into that service's **Display URL** field in Salesforce (Products → the service → Edit).

The button switches to **Pagar agora** right away through the live API, or on the next site deploy.

**Check:** click *Pagar agora*, pay with test card `4242 4242 4242 4242` (any future date and CVC) and you should land back on the site with "Pagamento recebido, obrigado." The payment appears in Stripe → Transactions.

To go live, activate the Stripe account (business details and bank account), create the same products and links in live mode, and replace the links in Salesforce.

---

## 5. Imovirtual (OLX)

Imovirtual publishing goes through the **OLX Group Real Estate Partner API**. You need an approved OLX partner application. Until then, the sync runs in **dry-run** mode: ads are prepared and logged, nothing is sent.

1. **Ask OLX for access** at <https://developer.olxgroup.com>. They ask what the project is, the volumes and your company details. OLX also gives you an Agency **test account** with rules: titles start with `[qatest-mercury]`, a fixed test description, and at most 5 active ads. The connector applies these rules on its own.
2. **Create the application** in the OLX Developer Hub:

   | Field | Value |
   |---|---|
   | Url | your website URL (step 3) |
   | Authentication callback url | `<API URL>/oauth/imovirtual/callback` |
   | Scopes | read adverts, write adverts (+ read leads if offered) |
   | Notification secret | copy it with the command below |
   | Notification callback url | `<API URL>/webhooks/olx` |
   | Notification flows | Advert Lifecycle, Publish Advert |

   ```sh
   # Copies the notification secret to the clipboard without showing it (macOS)
   aws ssm get-parameter --with-decryption --name /casa-douro/listing-api/olx-webhook-secret \
     --query Parameter.Value --output text | tr -d '\n' | pbcopy
   ```

   Click **Test Callback**; it should succeed.
3. **When OLX approves the app,** save its credentials as one line of JSON:

   ```sh
   ./integrations/listing-api/set-secret.sh imovirtual-credentials
   # paste: {"clientId":"…","clientSecret":"…","apiKey":"…"}
   ```

4. **Connect the agency account.** Open this URL in a browser and log in with the Imovirtual Agency account:

   ```
   <API URL>/oauth/imovirtual/start?token=<feed token>
   ```

   The feed token comes from `aws ssm get-parameter --with-decryption --name /casa-douro/listing-api/feed-token --query Parameter.Value --output text`. After you log in, you'll see "Imovirtual ligada". The tokens are saved in SSM and refreshed on their own.
5. **Publish a test ad:**

   ```sh
   curl -s -X POST "$API/publish" -H "x-api-key: $KEY" -H 'content-type: application/json' \
     -d '{"property":"CD-2026-028","portal":"Imovirtual"}'
   ```

   OLX processes ads asynchronously. The ad's status and public URL arrive on the portal publication (a child Asset of the property) a little later, through the webhook. Deactivate test ads when you're done.

Category and attribute codes (`urn:concept:…`) follow OLX's published examples. If OLX rejects a field, the error shows on the portal publication (its *Description*). Adjust `imovirtualPayload` in `integrations/listing-api/src/portals.mjs`.

**Idealista, Casa SAPO, SUPERCASA** have no open publishing API. Give them your XML feed URL (`<API URL>/feed/idealista.xml?token=<feed token>`) as part of their partner or feed agreement.

---

## 6. Check everything

Run the regression test:

```sh
SF_ORG=starter-demo node scripts/test/regression.mjs              # all 40 checks
SF_ORG=starter-demo node scripts/test/regression.mjs --read-only  # 35 checks, creates nothing
```

It checks the org, the API, AWS and the website, and prints PASS / FAIL for each. The read-only photo checks refuse missing, forged, expired and other-property upload links, disallowed file types and sizes, and direct access to the photos bucket. Five end-to-end checks create temporary `[regression] …` records or test photos and delete them at the end, even if a check fails:

- **Flows:** a property edit marks its ads *Pending*; a rental deal moved to *Contract Signed* sets the property to *Reserved*, then *Closed Won* sets it to *Rented*.
- **Onboarding:** a new sale property has 8 open items (3 common + 5 sale); rent items don't count for a sale; switched to rent with every item ticked, nothing is open.
- **Meet me:** a real booking creates a Lead (source *Website*, *Property of Interest* set) and an Event in the lead owner's calendar, and returns an `.ics` invite.
- **Photos, publish:** a generated 32×24 test image (with fake GPS data) is uploaded for a published property through a fresh link, approved, and checked on CloudFront (no EXIF left), in `/public/listings` and the website feed; then removed.
- **Photos, onboarding:** 6 test photos on a temporary draft property tick *At least 6 photos uploaded*; removing one doesn't untick it.

To check by hand instead:

| Check | How | Expected |
|---|---|---|
| Salesforce login | `curl -s $API/public/listings` | JSON list |
| Sync plan | `curl -s -H "x-api-key: $KEY" $API/sync/plan` | list of publish / update / skip |
| Feed | `curl -s "$API/feed/idealista.xml?token=$TOKEN"` | XML |
| Meet me | open `$API/meet?listing=CD-2026-028`, book a slot | Lead + Event in Salesforce, `.ics` invite |
| Website | open the site URL | listings, property pages, services |
| Payments | pay with `4242 4242 4242 4242` | back on site, payment in Stripe |
| Imovirtual | `POST /publish` with portal Imovirtual | Portal Publication gets URL + status |

Logs: `aws logs tail /aws/lambda/casa-douro-listing-api --follow`

## Remove everything

```sh
aws cloudformation delete-stack --stack-name casa-douro-site          # empty its bucket first
aws cloudformation delete-stack --stack-name casa-douro-listing-api
aws ssm delete-parameters --names $(aws ssm get-parameters-by-path --path /casa-douro/listing-api --query 'Parameters[].Name' --output text)
rm -rf ~/.config/casa-douro-listing-api
```

In Salesforce, delete the trial or run `node scripts/seed/reset.mjs --org starter-demo --yes` to remove the demo data (it deletes **all** accounts, contacts, leads, deals, products and assets in the org, so only use it on a demo org). In Stripe, archive the products and links.
