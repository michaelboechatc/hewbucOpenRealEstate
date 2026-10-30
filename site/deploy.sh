#!/usr/bin/env bash
# Build and publish the Casa Douro website to S3 + CloudFront.
#
#   SF_ORG=SSuiteRealEstate ./site/deploy.sh
#
# 1. exports public listings/services from Salesforce (site/build.mjs)
# 2. points the site at the listing API (config.js)
# 3. uploads to S3 and clears the CloudFront cache
set -euo pipefail
cd "$(dirname "$0")"

PROFILE="${AWS_PROFILE:-default}"
REGION="${REGION:-eu-central-1}"
STACK="casa-douro-site"
API_STACK="casa-douro-listing-api"
SF_ORG="${SF_ORG:?Set SF_ORG to the Salesforce org alias}"
AWS=(aws --profile "$PROFILE" --region "$REGION")

out() { "${AWS[@]}" cloudformation describe-stacks --stack-name "$1" --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue" --output text; }
API=$(out "$API_STACK" ApiUrl 2>/dev/null || true)
[ "$API" = "None" ] && API=""
PHOTOS=$(out "$API_STACK" PhotosBucket 2>/dev/null || true)
[ "$PHOTOS" = "None" ] && PHOTOS=""
"${AWS[@]}" cloudformation deploy --stack-name "$STACK" --template-file template.yaml --no-fail-on-empty-changeset \
  --parameter-overrides ApiUrl="${API%/}" PhotosBucket="$PHOTOS"
BUCKET=$(out "$STACK" BucketName)
DIST=$(out "$STACK" DistributionId)
SITE=$(out "$STACK" SiteUrl)

node build.mjs --org "$SF_ORG" --site "$SITE"
printf 'window.CASA_DOURO = { apiUrl: "%s" };\n' "${API%/}" > public/config.js

"${AWS[@]}" s3 sync public "s3://$BUCKET" --delete --exclude "data/*" --exclude "config.js" --cache-control "public, max-age=3600"
"${AWS[@]}" s3 sync public/data "s3://$BUCKET/data" --delete --cache-control "public, max-age=300"
"${AWS[@]}" s3 cp public/config.js "s3://$BUCKET/config.js" --cache-control "no-cache"
"${AWS[@]}" cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" >/dev/null

# keep the committed config.js generic
printf '// Overwritten by site/deploy.sh with the real listing API URL\nwindow.CASA_DOURO = { apiUrl: "" };\n' > public/config.js
echo "Site: $SITE"
