#!/bin/bash
set -euo pipefail
cd /opt/omni-group
export COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.docker.prod"

echo "=== BUILD atina-api (no-cache) + web ==="
# Prior build cached a COPY src layer from before data/*.ts landed in the tree.
$COMPOSE build --no-cache atina-api
$COMPOSE build web

echo "=== forge dir ==="
$COMPOSE run --rm --user root --no-deps atina-api sh -c "mkdir -p /var/omni/forge && chown -R atina:atina /var/omni/forge"

echo "=== MIGRATE ==="
$COMPOSE --profile setup run --rm migrate

echo "=== SEED ==="
$COMPOSE --profile setup run --rm seed

echo "=== UP postgres redis atina-api web (no caddy) ==="
$COMPOSE up -d postgres redis atina-api web
echo "SkipTls: not starting caddy (host already owns :80/:443)"

echo "=== PS ==="
$COMPOSE ps

echo "=== wait health ==="
for i in $(seq 1 60); do
  web=$(curl -sS -o /dev/null -w "%{http_code}" --connect-timeout 3 http://127.0.0.1:8080/api/health 2>/dev/null || echo 000)
  api=$(curl -sS -o /dev/null -w "%{http_code}" --connect-timeout 3 http://127.0.0.1:3000/health 2>/dev/null || echo 000)
  echo "try=$i web=$web api=$api"
  if [ "$web" = "200" ] && [ "$api" = "200" ]; then
    echo HEALTH_OK
    curl -sS http://127.0.0.1:8080/api/health | head -c 400; echo
    curl -sS http://127.0.0.1:3000/health | head -c 400; echo
    exit 0
  fi
  sleep 5
done
echo HEALTH_TIMEOUT
$COMPOSE ps
$COMPOSE logs --tail=80 atina-api web || true
exit 1
