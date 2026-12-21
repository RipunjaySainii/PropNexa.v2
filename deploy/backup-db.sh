#!/bin/sh
# PropNexa host/database backup script.
# Usage:
#   ./deploy/backup-db.sh
#
# Requires pg_dump (PostgreSQL client tools). On Linux ensure the executable bit
# is present: chmod +x deploy/backup-db.sh (Git index mode 100755 via
# `git update-index --chmod=+x deploy/backup-db.sh`).
#
# Connection: uses DATABASE_URL when set, otherwise standard PG* env vars
# (PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD).
# Local dumps are written to BACKUP_LOCAL_DIR (default: <repo>/var/backups) and
# pruned after BACKUP_LOCAL_RETENTION_DAYS (default: 7). When
# BACKUP_RCLONE_REMOTE is set, the new dump is uploaded with rclone.
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "${script_dir}/.." && pwd)

log() {
  printf '%s [backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

fail() {
  log "ERROR: $*" >&2
  exit 1
}

umask 077

backup_dir="${BACKUP_LOCAL_DIR:-${repo_root}/var/backups}"
retention_days="${BACKUP_LOCAL_RETENTION_DAYS:-7}"
rclone_remote="${BACKUP_RCLONE_REMOTE:-}"

case "$retention_days" in
  ''|*[!0-9]*)
    fail "BACKUP_LOCAL_RETENTION_DAYS must be a non-negative integer"
    ;;
esac

if [ -z "${DATABASE_URL:-}" ] && [ -z "${PGDATABASE:-}" ]; then
  fail "Set DATABASE_URL or PGDATABASE (with PG* connection vars) before running backup-db.sh"
fi

command -v pg_dump >/dev/null 2>&1 || fail "pg_dump is not installed or not on PATH"

db_label="${PGDATABASE:-propnexa}"
case "$db_label" in
  */*|'') db_label="propnexa" ;;
esac

mkdir -p "$backup_dir"

timestamp=$(date -u +%Y%m%dT%H%M%SZ)
dump_file="${backup_dir}/${db_label}_${timestamp}.dump"
partial_file="${dump_file}.partial"
cleanup() {
  rm -f "$partial_file"
}
trap cleanup EXIT INT TERM

log "dumping ${db_label} with pg_dump -Fc to ${dump_file}"
if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump -Fc --no-owner --no-privileges --file="$partial_file" "$DATABASE_URL"
else
  pg_dump -Fc --no-owner --no-privileges --file="$partial_file"
fi
mv "$partial_file" "$dump_file"
log "local backup written: ${dump_file}"

if ! find "$backup_dir" -type f -name '*.dump' -mtime +"$retention_days" -print -delete; then
  log "WARN: local retention pruning failed"
fi
log "local retention kept to ${retention_days} day(s) in ${backup_dir}"

if [ -n "$rclone_remote" ]; then
  command -v rclone >/dev/null 2>&1 \
    || fail "BACKUP_RCLONE_REMOTE is set but rclone is not installed or not on PATH"
  remote_dir="${rclone_remote%/}"
  log "uploading ${dump_file} to ${remote_dir}"
  rclone copy "$dump_file" "$remote_dir" --no-traverse
  log "rclone upload complete: ${remote_dir}"
else
  log "BACKUP_RCLONE_REMOTE is not set; skipping remote upload"
fi

log "done"
