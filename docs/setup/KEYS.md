# Keys and secrets

Every credential the kit uses: what it is, where it comes from, where it's stored, and how to change it.

**Rules**

- **No secrets in git.** `.gitignore` blocks `*.key`, `*.pem` and `.env`. Secrets live in **AWS SSM Parameter Store** as `SecureString` under `/casa-douro/listing-api/` (KMS-encrypted). Only the Lambda's role can read them.
- **Save a secret with `set-secret.sh <name>`.** Pass only the name, then paste the value at the hidden prompt. It doesn't show on screen or in your shell history, and the Lambda restarts so it picks up the new value. The script refuses unknown names.
- **Never paste a secret into a chat, ticket or commit message.**

```sh
./integrations/listing-api/set-secret.sh <name>
```

## Overview

| # | Secret | What it's for | Where it comes from | Stored in | Who creates it |
|---|---|---|---|---|---|
| 1 | Salesforce login key pair | The Lambda logs in to Salesforce (JWT bearer flow) | `scripts/setup/configure-login.sh` (OpenSSL) | Private key: `~/.config/casa-douro-listing-api/server.key` + SSM `sf-private-key`. Certificate: External Client App metadata | Script |
| 2 | Salesforce Consumer Key | Identifies the External Client App in that login | Salesforce Setup → External Client App Manager → Casa Douro Listing API → Settings → OAuth Settings | SSM `sf-client-id` | You copy, `set-secret.sh sf-client-id` |
| 3 | API key | Header `x-api-key` for admin endpoints (`/listings`, `/sync`, `/publish`, `/leads`) | Random, created by `deploy.sh` | SSM `api-key` | Script |
| 4 | Feed token | `?token=` for XML feeds, generic webhooks and the Imovirtual "connect" link | Random, created by `deploy.sh` | SSM `feed-token` | Script |
| 5 | OLX notification secret | Checks OLX webhook signatures (`x-signature`, HMAC-SHA1) | Random, created by `deploy.sh` | SSM `olx-webhook-secret` + OLX app form | Script, you paste it in OLX |
| 6 | OLX app credentials | Client ID, Client Secret, API key for the OLX partner API | OLX Developer Hub, after your app is approved | SSM `imovirtual-credentials` (JSON) | You, `set-secret.sh imovirtual-credentials` |
| 7 | OLX access / refresh token | Acts on behalf of the connected Imovirtual agency account | OLX, after you log in at `/oauth/imovirtual/start` | SSM `imovirtual-token` (JSON) | Lambda (writes and refreshes it) |
| 8 | OLX test account login | Logging in to Imovirtual as the test agency, to connect the app | OLX support email | Your own password manager (optional: SSM `imovirtual-test-account`, never read by the Lambda) | You |
| 9 | Stripe | **No key needed.** Payment links are public URLs | Stripe dashboard → Payment Links | Salesforce Product *Display URL* | You |
| 10 | AWS credentials | Running `deploy.sh` / `set-secret.sh` | AWS IAM | `~/.aws/credentials` (profile) | You |
| 11 | Salesforce CLI login | Deploying metadata, seeding data | `sf org login web` | Salesforce CLI's own store | You |
| 12 | Photo upload secret | Signs the owners' photo upload links (HMAC-SHA256 over property + expiry) | Random, created by `deploy.sh` | SSM `photo-upload-secret` | Script |

## Details

### 1. Salesforce login key pair

```sh
CONTACT_EMAIL=you@example.com ./scripts/setup/configure-login.sh
```

- Creates a 2048-bit RSA key and a self-signed certificate valid for 2 years in `~/.config/casa-douro-listing-api/` (`chmod 600`).
- Writes the certificate and your email into `force-app/main/default/extlClntAppOauthSettings/…` and `externalClientApps/…`. The certificate is public, so it can be committed. The private key must never be.
- `deploy.sh` copies the private key to SSM `sf-private-key` on the first run.
- **Rotate:** delete the folder, run the script again, redeploy `force-app`, then overwrite the SSM value and redeploy the API:
  ```sh
  aws ssm put-parameter --name /casa-douro/listing-api/sf-private-key --type SecureString --overwrite --value file://$HOME/.config/casa-douro-listing-api/server.key
  ```

### 2. Salesforce Consumer Key

- Find it under Setup → External Client App Manager → **Casa Douro Listing API** → Settings → OAuth Settings → **Consumer Key and Secret**. Salesforce emails a verification code.
- It starts with `3MVG`. It's an app identifier, not a password, but keep it out of public places anyway.
- It's only accepted once the app's **Policies** pre-authorize the *Listing API Integration* permission set and your user has that permission set.

### 3–5. Random tokens

`deploy.sh` creates these once (`openssl rand -hex …`) and never overwrites them. To read one:

```sh
aws ssm get-parameter --with-decryption --name /casa-douro/listing-api/api-key --query Parameter.Value --output text
```

To rotate one, run `./integrations/listing-api/set-secret.sh api-key` (or `feed-token`), then update every place that uses it: portal feed URLs, OLX app settings, your own scripts.

`photo-upload-secret` (12) works the same way. Rotating it (`set-secret.sh photo-upload-secret`) invalidates every upload link already sent; nothing else uses it.

### 6–7. OLX (Imovirtual)

- `imovirtual-credentials` is one line of JSON:
  ```json
  {"clientId":"…","clientSecret":"…","apiKey":"…"}
  ```
  Optional fields:
  - `"testMode": false` turns off the OLX test-account rules, once you're live.
  - `"autoSync": true` lets the 15-minute sync post, update and take down Imovirtual ads by itself. Off by default: ads change only through `/olx/adverts` (or `olx-demo.mjs`).
  - `"authUrl"` overrides the Imovirtual login page.
- The token in `imovirtual-token` lasts 1 hour, and the refresh token about a year. **Each refresh returns a new refresh token.** The Lambda saves it every time. This is the only parameter the Lambda is allowed to write.
- If the connection breaks (`Imovirtual not connected`), open `/oauth/imovirtual/start?token=<feed token>` again.

### 8. OLX test account

OLX sends a test Agency login (email and password). Use it only to log in when you connect the app. Keep it in a password manager, and ask OLX to rotate it once tests are done.

### 9. Stripe

Payment links (`https://buy.stripe.com/…`) aren't secret, so they go in the service's **Display URL** in Salesforce.

You'd only need a secret key (`sk_test_…` / `sk_live_…`) or a webhook signing secret (`whsec_…`) to record payments in Salesforce through a webhook. That isn't part of v1. If you add it, store them in SSM with the same `set-secret.sh` pattern. Never put them in the website.

## Where each one is read

| Secret | Read by |
|---|---|
| `sf-private-key`, `sf-client-id` | `src/salesforce.mjs` (JWT login) |
| `api-key`, `feed-token` | `src/index.mjs` (endpoint auth) |
| `olx-webhook-secret` | `src/olx.mjs` → `olxSignatureValid` |
| `photo-upload-secret` | `src/photos.mjs` → `uploadToken` / `checkUploadToken` |
| `imovirtual-credentials`, `imovirtual-token` | `src/olx.mjs`, `src/portals.mjs` |

The Lambda's IAM role (`integrations/listing-api/template.yaml`) can read `/casa-douro/listing-api/*`, write only `imovirtual-token`, and invoke itself (OLX events are processed in the background).
