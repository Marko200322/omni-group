#!/usr/bin/env bash
# Non-destructive weekly restore drill for the latest production backup set.
set -euo pipefail

ROOT="${ROOT:-/opt/omni-group}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups/postgres}"
PG_CONT="${PG_CONT:-omni-group-postgres-1}"
REDIS_CONT="${REDIS_CONT:-omni-group-redis-1}"
ATINA_CONT="${ATINA_CONT:-omni-group-atina-api-1}"
DB_USER="${DB_USER:-atina_user}"

PG_DUMP="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'atina-*.dump' -printf '%T@ %p\n' |
  sort -nr | awk 'NR==1 {$1=""; sub(/^ /, ""); print}')"
if [[ -z "$PG_DUMP" || ! -s "$PG_DUMP" ]]; then
  echo "RESTORE_DRILL_FAIL no Postgres dump in $BACKUP_DIR" >&2
  exit 1
fi

TS="$(basename "$PG_DUMP" | sed -E 's/^atina-.*-([0-9]{8}-[0-9]{6})\.dump$/\1/')"
if [[ ! "$TS" =~ ^[0-9]{8}-[0-9]{6}$ ]]; then
  echo "RESTORE_DRILL_FAIL cannot derive backup timestamp from $PG_DUMP" >&2
  exit 1
fi

VAULT="$BACKUP_DIR/forge-vault-$TS.db"
REDIS="$BACKUP_DIR/redis-$TS.rdb"
UPLOADS="$BACKUP_DIR/uploads-$TS.tar.gz"
DELIVERABLES="$BACKUP_DIR/deliverables-$TS.tar.gz"
for artifact in "$PG_DUMP" "$VAULT" "$REDIS" "$UPLOADS" "$DELIVERABLES"; do
  test -s "$artifact"
  test -s "$artifact.sha256"
  sha256sum -c "$artifact.sha256"
done

DRILL_DB="atina_restore_drill_$(date +%Y%m%d_%H%M%S)"
cleanup() {
  docker exec "$PG_CONT" dropdb -U "$DB_USER" --if-exists "$DRILL_DB" >/dev/null 2>&1 || true
  docker exec "$PG_CONT" rm -f /tmp/restore-drill.dump >/dev/null 2>&1 || true
  docker exec "$ATINA_CONT" rm -f /tmp/restore-drill-vault.db >/dev/null 2>&1 || true
  docker exec "$REDIS_CONT" rm -f /tmp/restore-drill.rdb >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker cp "$PG_DUMP" "$PG_CONT:/tmp/restore-drill.dump"
docker exec "$PG_CONT" pg_restore -l /tmp/restore-drill.dump >/dev/null
docker exec "$PG_CONT" createdb -U "$DB_USER" "$DRILL_DB"
docker exec "$PG_CONT" pg_restore -U "$DB_USER" -d "$DRILL_DB" \
  --no-owner --no-privileges /tmp/restore-drill.dump
TABLE_COUNT="$(docker exec "$PG_CONT" psql -U "$DB_USER" -d "$DRILL_DB" -Atc \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';")"
if [[ ! "$TABLE_COUNT" =~ ^[0-9]+$ || "$TABLE_COUNT" -lt 1 ]]; then
  echo "RESTORE_DRILL_FAIL restored database has no public tables" >&2
  exit 1
fi
LATEST_MIGRATION="$(docker exec "$PG_CONT" psql -U "$DB_USER" -d "$DRILL_DB" -Atc \
  "SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1;")"
if [[ -z "$LATEST_MIGRATION" ]]; then
  echo "RESTORE_DRILL_FAIL restored database has no schema_migrations rows" >&2
  exit 1
fi
CORE_ROWS="$(docker exec "$PG_CONT" psql -U "$DB_USER" -d "$DRILL_DB" -Atc \
  "SELECT 'users=' || (SELECT COUNT(*) FROM users) || ' payments=' || (SELECT COUNT(*) FROM payments) || ' invoices=' || (SELECT COUNT(*) FROM invoices);")"

docker cp "$VAULT" "$ATINA_CONT:/tmp/restore-drill-vault.db"
VAULT_OK="$(docker exec "$ATINA_CONT" node -e "
const sqlite3 = require('sqlite3');
const db = new sqlite3.Database('/tmp/restore-drill-vault.db', sqlite3.OPEN_READONLY);
db.get('PRAGMA integrity_check', (error, row) => {
  if (error) { console.error(error); process.exitCode = 1; }
  else { console.log(row.integrity_check); }
  db.close();
});
")"
[[ "$VAULT_OK" == "ok" ]]

docker cp "$REDIS" "$REDIS_CONT:/tmp/restore-drill.rdb"
docker exec "$REDIS_CONT" redis-check-rdb /tmp/restore-drill.rdb >/dev/null
tar -tzf "$UPLOADS" >/dev/null
tar -tzf "$DELIVERABLES" >/dev/null
# Backups taken before the order_documents volume existed have no contracts archive.
ORDER_DOCS="$BACKUP_DIR/order-documents-$TS.tar.gz"
ORDER_DOCS_STATUS=absent
if [[ -s "$ORDER_DOCS" ]]; then
  sha256sum -c "$ORDER_DOCS.sha256"
  tar -tzf "$ORDER_DOCS" >/dev/null
  ORDER_DOCS_STATUS=ok
fi

echo "RESTORE_DRILL_OK timestamp=$TS postgres_tables=$TABLE_COUNT latest_migration=$LATEST_MIGRATION $CORE_ROWS forge=ok redis=ok uploads=ok deliverables=ok order_documents=$ORDER_DOCS_STATUS"
