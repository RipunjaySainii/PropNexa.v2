#!/bin/sh
set -eu

log() {
  printf '%s [backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

fail() {
  log "ERROR: $*" >&2
  exit 1
}

for var in PGHOST PGDATABASE PGUSER PGPASSWORD BACKUP_S3_BUCKET BACKUP_ENCRYPTION_KEY; do
  eval "value=\${${var}:-}"
  [ -n "$value" ] || fail "missing required environment variable: ${var}"
done

[ "${#BACKUP_ENCRYPTION_KEY}" -ge 32 ] \
  || fail "BACKUP_ENCRYPTION_KEY must be at least 32 characters"

export AWS_DEFAULT_REGION="${BACKUP_S3_REGION:-${AWS_REGION:-ap-south-1}}"
export AWS_DEFAULT_OUTPUT=json

backup_prefix="$(printf '%s' "${BACKUP_S3_PREFIX:-postgres-backups}" | sed 's#^/*##; s#/*$##')"
prefix_with_slash="${backup_prefix:+${backup_prefix}/}"
retention_days="${BACKUP_RETENTION_DAYS:-30}"

case "$retention_days" in
  ''|*[!0-9]*)
    fail "BACKUP_RETENTION_DAYS must be a non-negative integer"
    ;;
esac

run_aws() {
  if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
    aws --endpoint-url "$BACKUP_S3_ENDPOINT" "$@"
  else
    aws "$@"
  fi
}

tmp_dir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT INT TERM

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump_file="${tmp_dir}/${PGDATABASE}_${timestamp}.dump"
enc_file="${dump_file}.enc"
object_name="${PGDATABASE}_${timestamp}.dump.enc"
object_key="${prefix_with_slash}${object_name}"

log "dumping database '${PGDATABASE}' from ${PGHOST}:${PGPORT:-5432}"
pg_dump \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-privileges \
  --file="$dump_file"

log "encrypting dump with AES-256-CBC/PBKDF2"
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -md sha256 \
  -in "$dump_file" \
  -out "$enc_file" \
  -pass env:BACKUP_ENCRYPTION_KEY
rm -f "$dump_file"

log "uploading s3://${BACKUP_S3_BUCKET}/${object_key}"
set -- s3 cp "$enc_file" "s3://${BACKUP_S3_BUCKET}/${object_key}" --only-show-errors
if [ -n "${BACKUP_S3_SSE:-}" ]; then
  set -- "$@" --sse "$BACKUP_S3_SSE"
fi
run_aws "$@"

log "backup uploaded (${object_name})"

if [ "$retention_days" -gt 0 ]; then
  listing_file="${tmp_dir}/objects.txt"
  if run_aws s3 ls "s3://${BACKUP_S3_BUCKET}/${prefix_with_slash}" > "$listing_file"; then
    cutoff_epoch="$(( $(date -u +%s) - retention_days * 86400 ))"
    while read -r listing_date listing_time _size object_path; do
      [ -n "${object_path:-}" ] || continue
      case "$object_path" in
        *.dump.enc) ;;
        *) continue ;;
      esac
      object_epoch="$(date -u -d "${listing_date} ${listing_time}" +%s 2>/dev/null || true)"
      [ -n "$object_epoch" ] || continue
      if [ "$object_epoch" -lt "$cutoff_epoch" ]; then
        log "deleting expired backup s3://${BACKUP_S3_BUCKET}/${object_path}"
        run_aws s3 rm "s3://${BACKUP_S3_BUCKET}/${object_path}" --only-show-errors \
          || log "WARN: failed to delete expired backup ${object_path}"
      fi
    done < "$listing_file"
  else
    log "WARN: unable to list backups for retention pruning; skipping prune"
  fi
fi

log "done"
