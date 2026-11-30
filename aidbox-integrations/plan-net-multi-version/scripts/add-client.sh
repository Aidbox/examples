#!/usr/bin/env bash
# Register a new API client in Keycloak and give it roles. Nothing changes in
# Kong or Aidbox: both trust any token from the realm, and the roles in the
# token decide which versions the client can read.
#
#   scripts/add-client.sh <client-id> <role> [more roles...]
#
# Roles: plannet-1.0.0-reader, plannet-1.2.0-reader
set -euo pipefail
id=${1:?client id}; shift
[ $# -gt 0 ] || { echo "give at least one role: plannet-1.0.0-reader and/or plannet-1.2.0-reader" >&2; exit 1; }
secret=$(openssl rand -hex 16)

kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@"; }
kc config credentials --server http://localhost:8080 --realm master --user admin --password admin >/dev/null 2>&1

# A confidential client that can only use client_credentials. The "roles" scope
# puts the realm roles into realm_access.roles.
kc create clients -r plannet -f - >/dev/null <<JSON
{
  "clientId": "$id", "secret": "$secret", "enabled": true, "protocol": "openid-connect",
  "publicClient": false, "serviceAccountsEnabled": true, "standardFlowEnabled": false,
  "directAccessGrantsEnabled": false, "fullScopeAllowed": false,
  "defaultClientScopes": ["basic", "roles"]
}
JSON

# Roles belong to the client's service-account user.
for role in "$@"; do
  kc add-roles -r plannet --uusername "service-account-$id" --rolename "$role"
done

echo "client_id=$id"
echo "client_secret=$secret"
