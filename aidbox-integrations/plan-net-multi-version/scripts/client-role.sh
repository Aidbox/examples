#!/usr/bin/env bash
# Grant or revoke a role for an existing client. Takes effect with the client's
# next token; tokens already issued keep their roles until they expire (5 min).
#
#   scripts/client-role.sh grant  <client-id> <role>
#   scripts/client-role.sh revoke <client-id> <role>
#   scripts/client-role.sh list   <client-id>
set -euo pipefail
action=${1:?grant, revoke or list}; id=${2:?client id}

kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@"; }
kc config credentials --server http://localhost:8080 --realm master --user admin --password admin >/dev/null 2>&1

case $action in
  grant)  kc add-roles    -r plannet --uusername "service-account-$id" --rolename "${3:?role}" ;;
  revoke) kc remove-roles -r plannet --uusername "service-account-$id" --rolename "${3:?role}" ;;
  list)   kc get-roles    -r plannet --uusername "service-account-$id" --effective --fields name --format csv --noquotes | grep "^plannet-" ;;
  *) echo "unknown action: $action" >&2; exit 1 ;;
esac
