#!/bin/bash
set -euo pipefail
cd /opt/omni-group

cp -f .env.vps.prod .env.docker.prod
cp -f atina-platform/atina/.env.vps.prod atina-platform/atina/.env.docker.prod
cp -f apps/omnigroup-web/.env.vps.production apps/omnigroup-web/.env.production

set_kv() {
  local file="$1" key="$2" val="$3"
  if [ ! -f "$file" ]; then
    echo "MISSING $file" >&2
    return 1
  fi
  if grep -q "^${key}=" "$file" 2>/dev/null; then
    # escape | in val for sed
    local esc
    esc=$(printf '%s' "$val" | sed 's/[|&/]/\\&/g')
    sed -i "s|^${key}=.*|${key}=${esc}|" "$file"
  else
    echo "${key}=${val}" >> "$file"
  fi
}

DOMAIN="164.68.127.15"
WEB="http://${DOMAIN}:8080"
API="http://${DOMAIN}:3000"

for f in .env.docker.prod atina-platform/atina/.env.docker.prod; do
  set_kv "$f" WEB_PORT 8080
  set_kv "$f" ATINA_PORT 3000
  set_kv "$f" SITE_DOMAIN "$DOMAIN"
  set_kv "$f" API_DOMAIN "$DOMAIN"
  set_kv "$f" APP_URL "$WEB"
  set_kv "$f" WEB_URL "$WEB"
  set_kv "$f" PUBLIC_WEB_URL "$WEB"
  set_kv "$f" ATINA_PUBLIC_URL "$API"
done

set_kv .env.docker.prod NEXT_PUBLIC_ATINA_API_BASE "$API"
set_kv .env.docker.prod NEXT_PUBLIC_SITE_URL "$WEB"
set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_ATINA_API_BASE "$API"
set_kv apps/omnigroup-web/.env.production ATINA_API_BASE "$API"
set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_SITE_URL "$WEB"
# SkipTls HTTP — cookies must not be Secure-only
set_kv .env.docker.prod COOKIE_SECURE false
set_kv apps/omnigroup-web/.env.production COOKIE_SECURE false

echo "--- key flags (masked) ---"
grep -E '^(DB_PASSWORD|WEB_PORT|ATINA_PORT|NEXT_PUBLIC_SITE_URL|NEXT_PUBLIC_ATINA_API_BASE)=' .env.docker.prod | sed 's/=.*/=***/'
echo ENV_PATCH_OK
echo "--- listeners 80/443 (nexora) ---"
ss -tlnp | grep -E ':80 |:443 ' || true
echo "--- docker ---"
docker --version
docker compose version
