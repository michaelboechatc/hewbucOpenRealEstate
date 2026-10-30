#!/usr/bin/env bash
# Deploy the Casa Douro listing API to AWS (Lambda + Function URL) with CloudFormation.
#
#   ./deploy.sh                  # uses AWS_PROFILE (default: default) and REGION (default: eu-central-1)
#
# Secrets live in SSM Parameter Store (SecureString), created on first run:
#   $SSM_PREFIX/sf-private-key   JWT signing key  (from ~/.config/casa-douro-listing-api/server.key)
#   $SSM_PREFIX/api-key          x-api-key for /listings, /publish, /leads   (random)
#   $SSM_PREFIX/feed-token       token for /feed/*.xml and /webhooks/*       (random)
#   $SSM_PREFIX/olx-webhook-secret  Notification secret for the OLX app          (random)
#   $SSM_PREFIX/photo-upload-secret signs the owners' photo upload links          (random)
#   $SSM_PREFIX/sf-client-id     consumer key of the "Casa Douro Listing API" External Client App
#   $SSM_PREFIX/imovirtual-credentials  OLX partner credentials (JSON); set with ./set-secret.sh
set -euo pipefail
cd "$(dirname "$0")"

PROFILE="${AWS_PROFILE:-default}"
REGION="${REGION:-eu-central-1}"
STACK="casa-douro-listing-api"
SSM_PREFIX="/casa-douro/listing-api"
KEYS="$HOME/.config/casa-douro-listing-api"
SF_USERNAME="${SF_USERNAME:?Set SF_USERNAME to the Salesforce user the API runs as}"
AWS=(aws --profile "$PROFILE" --region "$REGION")

ACCOUNT=$("${AWS[@]}" sts get-caller-identity --query Account --output text)
BUCKET="casa-douro-artifacts-$ACCOUNT-$REGION"
echo "Account $ACCOUNT, region $REGION, stack $STACK"

# 1. Artifact bucket (private, encrypted by default)
if ! "${AWS[@]}" s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  "${AWS[@]}" s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration LocationConstraint="$REGION" >/dev/null
  "${AWS[@]}" s3api put-public-access-block --bucket "$BUCKET" \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  echo "Created bucket $BUCKET"
fi

# 2. Secrets (only created when missing, never overwritten)
put_secret() {
  if ! "${AWS[@]}" ssm get-parameter --name "$SSM_PREFIX/$1" >/dev/null 2>&1; then
    "${AWS[@]}" ssm put-parameter --name "$SSM_PREFIX/$1" --type SecureString --value "$2" >/dev/null
    echo "Created secret $SSM_PREFIX/$1"
  fi
}
put_secret sf-private-key "$(cat "$KEYS/server.key")"
put_secret api-key "$(openssl rand -hex 24)"
put_secret feed-token "$(openssl rand -hex 16)"
put_secret sf-client-id "not-set"
put_secret imovirtual-credentials "null"
put_secret olx-webhook-secret "$(openssl rand -hex 24)"
put_secret photo-upload-secret "$(openssl rand -hex 32)"

# 3. Package code
KEY="listing-api/$(date +%Y%m%d%H%M%S).zip"
ZIP="$(mktemp -d)/listing-api.zip"
(cd src && zip -qr "$ZIP" .)
"${AWS[@]}" s3 cp "$ZIP" "s3://$BUCKET/$KEY" --quiet

# 4. Deploy stack. When the site stack exists, its URL is used for photos, the upload page and Imovirtual
#    test images, and its CloudFront cache is cleared when photos change. First install: deploy the site,
#    then run this script again.
site_out() { "${AWS[@]}" cloudformation describe-stacks --stack-name casa-douro-site --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text 2>/dev/null || true; }
SITE_URL=$(site_out SiteUrl); [ "$SITE_URL" = "None" ] && SITE_URL=""
SITE_DIST=$(site_out DistributionId); [ "$SITE_DIST" = "None" ] && SITE_DIST=""
"${AWS[@]}" cloudformation deploy --stack-name "$STACK" --template-file template.yaml \
  --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
  --parameter-overrides CodeBucket="$BUCKET" CodeKey="$KEY" SsmPrefix="$SSM_PREFIX" \
    SfUsername="$SF_USERNAME" SiteUrl="${SITE_URL%/}" SiteDistributionId="$SITE_DIST"

URL=$("${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)
echo
echo "API URL: $URL"
echo "API key:    aws --profile $PROFILE --region $REGION ssm get-parameter --with-decryption --name $SSM_PREFIX/api-key --query Parameter.Value --output text"
echo "Feed token: aws --profile $PROFILE --region $REGION ssm get-parameter --with-decryption --name $SSM_PREFIX/feed-token --query Parameter.Value --output text"
