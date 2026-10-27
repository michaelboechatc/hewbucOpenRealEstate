#!/usr/bin/env bash
# Store a secret for the listing API in SSM Parameter Store without it showing on screen
# or in shell history.
#
#   ./set-secret.sh sf-client-id             # consumer key from Salesforce (External Client App)
#   ./set-secret.sh imovirtual-credentials   # OLX partner credentials, as one line of JSON:
#       {"apiUrl":"...","tokenUrl":"...","clientId":"...","clientSecret":"...","apiKey":"...","refreshToken":"..."}
set -euo pipefail
NAME="${1:?Usage: ./set-secret.sh <sf-client-id|imovirtual-credentials|api-key|feed-token>}"
PROFILE="${AWS_PROFILE:-default}"
REGION="${REGION:-eu-central-1}"
SSM_PREFIX="/casa-douro/listing-api"

read -rsp "Value for $NAME (hidden): " VALUE; echo
[ -n "$VALUE" ] || { echo "Empty value, nothing saved."; exit 1; }
if [ "$NAME" = "imovirtual-credentials" ]; then
  printf '%s' "$VALUE" | python3 -c 'import json,sys; json.load(sys.stdin)' || { echo "Not valid JSON, nothing saved."; exit 1; }
fi
aws --profile "$PROFILE" --region "$REGION" ssm put-parameter --name "$SSM_PREFIX/$NAME" \
  --type SecureString --overwrite --value "$VALUE" >/dev/null
unset VALUE
# Lambda caches config while warm; force a cold start so it picks up the new value
aws --profile "$PROFILE" --region "$REGION" lambda update-function-configuration --function-name casa-douro-listing-api \
  --description "secret $NAME updated $(date -u +%FT%TZ)" >/dev/null 2>&1 || true
echo "Saved $SSM_PREFIX/$NAME"
