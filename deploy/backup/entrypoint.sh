#!/bin/sh
set -u

log() {
  printf '%s [backup-entrypoint] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

run_backup() {
  if /usr/local/bin/backup-postgres.sh; then
    log "backup cycle completed"
  else
    log "backup cycle failed; will retry on the next interval" >&2
  fi
}

trap 'exit 0' TERM INT

if [ "${BACKUP_RUN_ON_START:-true}" = "true" ]; then
  run_backup
fi

interval="${BACKUP_INTERVAL_SECONDS:-86400}"
case "$interval" in
  ''|*[!0-9]*|0)
    log "invalid BACKUP_INTERVAL_SECONDS='${interval}'; falling back to 86400"
    interval=86400
    ;;
esac

while true; do
  sleep "$interval" &
  wait "$!" || exit 0
  run_backup
done
