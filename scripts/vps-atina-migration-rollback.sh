#!/usr/bin/env bash
# Roll the production database back after a bad migration (docs/DEPLOY-NEW-SERVER.md §13).
#
#   plan <version>       show which migrations newer than <version> would be rolled back (no changes)
#   down <version>       run the down scripts of every applied migration newer than <version> (060 and later)
#   restore [dump]       replace the database with a backup set (newest atina-*.dump when omitted), plus the
#                        client deliverables, contracts and Forge vault from the same set
#
# Both changing modes take a fresh backup first, stop atina-api and web, and leave them stopped: start them only
# after checking out the code that matches the restored schema (backups/last-good-sha).
set -euo pipefail

ROOT="${ROOT:-/opt/omni-group}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups/postgres}"
PG_CONT="${PG_CONT:-omni-group-postgres-1}"
ATINA_CONT="${ATINA_CONT:-omni-group-atina-api-1}"
DB_USER="${DB_USER:-atina_user}"
DB_NAME="${DB_NAME:-atina_saas_db}"
COMPOSE="${COMPOSE:-docker compose -f $ROOT/docker-compose.prod.yml --env-file $ROOT/.env.docker.prod}"
# SKIP_PRE_BACKUP=1 skips the safety backup; SKIP_FILES=1 restores only the database; ASSUME_YES=1 skips the prompt.

die() { echo "MIGRATION_ROLLBACK_FAIL $*" >&2; exit 1; }

confirm() {
  [[ "${ASSUME_YES:-}" == "1" ]] && return 0
  [[ -t 0 ]] || die "not a terminal; set ASSUME_YES=1 to run non-interactively"
  read -r -p "$1 Type YES to continue: " answer
  [[ "$answer" == "YES" ]] || die "aborted"
}

psql_admin() {
  docker exec "$PG_CONT" psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -qAtc "$1"
}

migrate_down() {
  # --build: the down scripts ship with the checked-out code, not with an older migrate image.
  # shellcheck disable=SC2086
  $COMPOSE --profile setup run --rm --build migrate npx ts-node src/database/migrate-down.ts "$@"
}

pre_backup() {
  if [[ "${SKIP_PRE_BACKUP:-}" == "1" ]]; then
    echo "Skipping safety backup (SKIP_PRE_BACKUP=1)"
    return
  fi
  ROOT="$ROOT" BACKUP_DIR="$BACKUP_DIR" bash "$ROOT/scripts/vps-atina-pg-backup.sh"
}

stop_app() {
  # shellcheck disable=SC2086
  $COMPOSE stop atina-api web
}

cmd_plan() {
  local version="${1:?usage: plan <version>}"
  migrate_down --to "$version" --dry-run
}

cmd_down() {
  local version="${1:?usage: down <version>}"
  migrate_down --to "$version" --dry-run
  confirm "Roll back every migration newer than $version?"
  pre_backup
  stop_app
  migrate_down --to "$version"
  echo "MIGRATION_ROLLBACK_OK mode=down to=$version"
}

cmd_restore() {
  local dump="${1:-}"
  if [[ -z "$dump" ]]; then
    dump="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'atina-*.dump' -printf '%T@ %p\n' |
      sort -nr | awk 'NR==1 {$1=""; sub(/^ /, ""); print}')"
  fi
  [[ -n "$dump" && -s "$dump" ]] || die "no Postgres dump found (looked in $BACKUP_DIR)"
  [[ -s "$dump.sha256" ]] || die "missing checksum $dump.sha256"
  sha256sum -c "$dump.sha256" >/dev/null || die "checksum mismatch for $dump"

  local ts
  ts="$(basename "$dump" | sed -E 's/^atina-.*-([0-9]{8}-[0-9]{6})\.dump$/\1/')"
  [[ "$ts" =~ ^[0-9]{8}-[0-9]{6}$ ]] || die "cannot derive backup timestamp from $dump"

  confirm "Replace database $DB_NAME with backup $ts? Payments and orders after $ts will no longer be in it."
  pre_backup
  stop_app

  local now restore_db old_db
  now="$(date +%Y%m%d_%H%M%S)"
  restore_db="${DB_NAME}_restore_${now}"
  old_db="${DB_NAME}_pre_restore_${now}"

  docker cp "$dump" "$PG_CONT:/tmp/rollback-restore.dump"
  trap 'docker exec "$PG_CONT" rm -f /tmp/rollback-restore.dump >/dev/null 2>&1 || true' EXIT
  docker exec "$PG_CONT" createdb -U "$DB_USER" "$restore_db"
  if ! docker exec "$PG_CONT" pg_restore -U "$DB_USER" -d "$restore_db" --no-owner --no-privileges \
    --exit-on-error /tmp/rollback-restore.dump; then
    docker exec "$PG_CONT" dropdb -U "$DB_USER" --if-exists "$restore_db" || true
    die "pg_restore failed; $DB_NAME was not changed"
  fi
  local latest
  latest="$(docker exec "$PG_CONT" psql -U "$DB_USER" -d "$restore_db" -Atc \
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1;')"
  [[ -n "$latest" ]] || die "restored copy has no schema_migrations rows; $DB_NAME was not changed"

  # Swap by rename so the replaced database is kept for inspection instead of being dropped.
  psql_admin "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid();" >/dev/null
  psql_admin "ALTER DATABASE \"$DB_NAME\" RENAME TO \"$old_db\";"
  psql_admin "ALTER DATABASE \"$restore_db\" RENAME TO \"$DB_NAME\";"

  local files=skipped
  if [[ "${SKIP_FILES:-}" != "1" ]]; then
    local deliverables="$BACKUP_DIR/deliverables-$ts.tar.gz"
    local order_docs="$BACKUP_DIR/order-documents-$ts.tar.gz"
    local vault="$BACKUP_DIR/forge-vault-$ts.db"
    if [[ -s "$deliverables" ]]; then
      docker run --rm --volumes-from "$ATINA_CONT" -v "$BACKUP_DIR:/backup" alpine:3.20 \
        tar -xzf "/backup/$(basename "$deliverables")" -C /app/data/client-deliverables
    fi
    if [[ -s "$order_docs" ]]; then
      docker run --rm --volumes-from "$ATINA_CONT" -v "$BACKUP_DIR:/backup" alpine:3.20 \
        sh -c 'mkdir -p /app/data/order-documents && tar -xzf "/backup/$1" -C /app/data/order-documents' _ "$(basename "$order_docs")"
    fi
    if [[ -s "$vault" ]]; then
      docker run --rm --volumes-from "$ATINA_CONT" -v "$BACKUP_DIR:/backup" alpine:3.20 \
        cp "/backup/$(basename "$vault")" /var/omni/forge/vault.db
    fi
    files=restored
  fi

  echo "MIGRATION_ROLLBACK_OK mode=restore backup=$ts latest_migration=$latest previous_db=$old_db files=$files"
}

case "${1:-}" in
  plan) shift; cmd_plan "$@" ;;
  down) shift; cmd_down "$@" ;;
  restore) shift; cmd_restore "$@" ;;
  *) sed -n '2,11p' "$0"; exit 2 ;;
esac
