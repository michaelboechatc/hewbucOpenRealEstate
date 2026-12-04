#!/usr/bin/env bash
# Store a secret for the listing API in SSM Parameter Store without it showing on screen
# or in shell history.
#
#   ./set-secret.sh sf-client-id             # consumer key from Salesforce (External Client App)
#   ./set-secret.sh imovirtual-credentials   # OLX app credentials, as one line of JSON:
#       {"clientId":"...","clientSecret":"...","apiKey":"...","webhookSecret":"..."}
#   ./set-secret.sh altaflow-config          # altaFlow e-signature (docs/e-signature.md), one line of JSON:
#       {"orgId":"...","templateId":"...","documentId":"...","clientId":"...","userId":"...",
#        "privateKey":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n","webhookToken":"<random>"}
set -euo pipefail
NAME="${1:?Usage: ./set-secret.sh <sf-client-id|imovirtual-credentials|altaflow-config|api-key|feed-token|photo-upload-secret>}"
PROFILE="${AWS_PROFILE:-default}"
REGION="${REGION:-eu-central-1}"
SSM_PREFIX="/casa-douro/listing-api"
case "$NAME" in
  sf-client-id|imovirtual-credentials|altaflow-config|api-key|feed-token|photo-upload-secret) ;;
  *) echo "Unknown secret name. Use one of: sf-client-id, imovirtual-credentials, altaflow-config, api-key, feed-token, photo-upload-secret."
     echo "Pass only the name here; you'll paste the value at the hidden prompt."; exit 1 ;;
esac

read -rsp "Value for $NAME (hidden): " VALUE; echo
[ -n "$VALUE" ] || { echo "Empty value, nothing saved."; exit 1; }
if [ "$NAME" = "imovirtual-credentials" ] || [ "$NAME" = "altaflow-config" ]; then
  printf '%s' "$VALUE" | python3 -c 'import json,sys; json.load(sys.stdin)' || { echo "Not valid JSON, nothing saved."; exit 1; }
fi
aws --profile "$PROFILE" --region "$REGION" ssm put-parameter --name "$SSM_PREFIX/$NAME" \
  --type SecureString --overwrite --value "$VALUE" >/dev/null
unset VALUE
# Lambda caches config while warm; force a cold start so it picks up the new value
aws --profile "$PROFILE" --region "$REGION" lambda update-function-configuration --function-name casa-douro-listing-api \
  --description "secret $NAME updated $(date -u +%FT%TZ)" >/dev/null 2>&1 || true
echo "Saved $SSM_PREFIX/$NAME"
