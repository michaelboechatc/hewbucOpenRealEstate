#!/usr/bin/env bash
# One-time setup before deploying to your own org: creates the key pair the listing API
# uses to log in to Salesforce (JWT), and writes your contact email + certificate into the
# External Client App metadata.
#
#   CONTACT_EMAIL=you@example.com ./scripts/setup/configure-login.sh
#
# The private key stays in ~/.config/casa-douro-listing-api (never commit it).
# The certificate is public; it's fine if it ends up in your own repo.
set -euo pipefail
cd "$(dirname "$0")/../.."

EMAIL="${CONTACT_EMAIL:?Set CONTACT_EMAIL to the admin email for the External Client App}"
KEYS="$HOME/.config/casa-douro-listing-api"
ECA="force-app/main/default/externalClientApps/Casa_Douro_Listing_API.eca-meta.xml"
OAUTH="force-app/main/default/extlClntAppGlobalOauthSets/Casa_Douro_Listing_API_glbloauth.ecaGlblOauth-meta.xml"

mkdir -p "$KEYS" && chmod 700 "$KEYS"
if [ ! -f "$KEYS/server.key" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -keyout "$KEYS/server.key" -out "$KEYS/server.crt" \
    -days 730 -subj "/CN=casa-douro-listing-api" 2>/dev/null
  chmod 600 "$KEYS/server.key"
  echo "Created key pair in $KEYS"
fi

python3 - "$ECA" "$OAUTH" "$EMAIL" "$KEYS/server.crt" <<'EOF'
import re, sys
eca, oauth, email, crt = sys.argv[1:]
s = open(eca).read()
s = re.sub(r"<contactEmail>.*?</contactEmail>", f"<contactEmail>{email}</contactEmail>", s)
open(eca, "w").write(s)
cert = open(crt).read().strip()
s = open(oauth).read()
s = re.sub(r"<certificate>.*?</certificate>", f"<certificate>{cert}</certificate>", s, flags=re.S)
open(oauth, "w").write(s)
EOF
echo "Updated $ECA and $OAUTH"
