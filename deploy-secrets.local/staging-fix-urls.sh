#!/bin/bash
set -euo pipefail
cd /opt/omni-group

set_kv() {
  local file="$1" key="$2" val="$3"
  if [ ! -f "$file" ]; then
    echo "MISSING $file" >&2
    return 1
  fi
  if grep -q "^${key}=" "$file" 2>/dev/null; then
    python3 - "$file" "$key" "$val" <<'PY'
import sys
path, key, val = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(path, encoding="utf-8").read().splitlines()
out, found = [], False
for line in lines:
    if line.startswith(key + "="):
        out.append(f"{key}={val}")
        found = True
    else:
        out.append(line)
if not found:
    out.append(f"{key}={val}")
open(path, "w", encoding="utf-8", newline="\n").write("\n".join(out) + "\n")
PY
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
  set_kv "$f" NEXT_PUBLIC_SITE_URL "$WEB"
  set_kv "$f" NEXT_PUBLIC_ATINA_API_BASE "$API"
done

set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_SITE_URL "$WEB"
set_kv apps/omnigroup-web/.env.production NEXT_PUBLIC_ATINA_API_BASE "$API"
set_kv apps/omnigroup-web/.env.production ATINA_API_BASE "http://atina-api:3000"

echo "=== after fix ==="
grep -E '^(NEXT_PUBLIC_SITE_URL|NEXT_PUBLIC_ATINA_API_BASE|APP_URL|WEB_PORT|ATINA_PORT)=' .env.docker.prod
grep -E '^(NEXT_PUBLIC_SITE_URL|NEXT_PUBLIC_ATINA_API_BASE|ATINA_API_BASE)=' apps/omnigroup-web/.env.production

echo "=== rebuild web + recreate ==="
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod build web
docker compose -f docker-compose.prod.yml --env-file .env.docker.prod up -d --no-deps --force-recreate web

echo "=== wait web health ==="
for i in $(seq 1 40); do
  code=$(curl -sS -o /dev/null -w "%{http_code}" --connect-timeout 3 http://127.0.0.1:8080/api/health 2>/dev/null || echo 000)
  body=$(curl -sS --connect-timeout 3 http://127.0.0.1:8080/api/health 2>/dev/null || true)
  echo "try=$i code=$code body=$body"
  if [ "$code" = "200" ] && echo "$body" | grep -q '164.68.127.15:8080'; then
    echo URL_FIX_OK
    exit 0
  fi
  if [ "$code" = "200" ] && [ "$i" -ge 15 ]; then
    # accept health even if siteUrl string still odd — print and continue check
    echo "$body"
  fi
  sleep 5
done
echo URL_FIX_TIMEOUT
exit 1
