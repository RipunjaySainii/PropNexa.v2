# Production Deployment (Docker Compose, Caddy, S3 Backups)

This directory set up a single-host production deployment:

- `docker-compose.prod.yml` — PostgreSQL 17, NestJS API, Next.js web app, Caddy, and the
  encrypted backup worker.
- `apps/api/Dockerfile`, `apps/web/Dockerfile` — multi-stage production images built from the
  pnpm monorepo.
- `deploy/Caddyfile` — automatic HTTPS via ACME, `/api/*` routed to the API, everything else to
  the web app.
- `deploy/backup/` — `pg_dump` → AES-256-CBC/PBKDF2 encryption → S3 upload → retention pruning.
- `deploy/env.production.example` — environment template. Copy to `deploy/env.production`
  (gitignored) and replace every placeholder.

```text
Internet :80/:443
        │
     Caddy (TLS)
     ├── /api/*  ──► api:4000  ──► postgres:5432 (internal only)
     └── /*      ──► web:3000
backup ──► postgres:5432 ──► encrypted dump ──► private S3 backup bucket
```

## 1. Prerequisites

- Docker Engine / Docker Desktop with Docker Compose v2.
- DNS `A`/`AAAA` record for `APP_DOMAIN` pointing at the host, with ports `80` and `443` (TCP
  and UDP for HTTP/3) reachable from the internet for ACME certificate issuance.
- A private S3 bucket for application documents (`S3_BUCKET`) and a separate private bucket for
  database backups (`BACKUP_S3_BUCKET`). Enable Block Public Access, default encryption and
  versioning or lifecycle rules on both.
- Credentials or an IAM role with `s3:PutObject`/`s3:GetObject` (documents) and
  `s3:PutObject`/`s3:ListBucket`/`s3:DeleteObject` (backups), scoped to those buckets.

## 2. Configure environment

```powershell
Copy-Item deploy\env.production.example deploy\env.production
```

Edit `deploy/env.production` and replace every placeholder. Notes:

- `APP_DOMAIN` is hostname only (e.g. `propnexa.example.com`); `PUBLIC_ORIGIN` is the matching
  exact HTTPS origin (e.g. `https://propnexa.example.com`) with no trailing slash.
- `POSTGRES_PASSWORD` is embedded in `DATABASE_URL`; use URL-safe characters.
- Generate independent secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`,
  `PHONE_HASH_PEPPER`, `BACKUP_ENCRYPTION_KEY`, and a base64 32-byte
  `FIELD_ENCRYPTION_KEY`:

  ```powershell
  [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
  ```

- Store `BACKUP_ENCRYPTION_KEY` separately from the S3 credentials (e.g. a secrets manager).
  Without it, encrypted backups cannot be restored.
- `STORAGE_DRIVER=s3` keeps KYC and project documents in the private documents bucket. Do not
  use local disk storage in production.
- `OTP_DRIVER=console` is a development stub and is rejected when `NODE_ENV=production` unless
  `ALLOW_CONSOLE_OTP=true` is explicitly set as a temporary staging override (which logs a loud
  warning). Use a `msg91`, `fast2sms`, or `whatsapp` driver with its credentials filled in
  before live launch (see the security checklist in the root `README.md`).
- Email OTP delivery is configured separately with `EMAIL_DRIVER` (`smtp`, `resend`, or
  development-only `console`). `EMAIL_DRIVER=console` is likewise rejected when
  `NODE_ENV=production` unless `ALLOW_CONSOLE_OTP=true` is set explicitly as a staging override
  with a loud `SECURITY WARNING` in the API logs. For live email delivery use either:
  - **SMTP** (e.g. Zoho Mail): set `EMAIL_DRIVER=smtp`, `SMTP_HOST` (e.g. `smtp.zoho.in`),
    `SMTP_USER`, `SMTP_PASS` (an app-specific password), and `EMAIL_FROM`. Use `SMTP_PORT=465`
    with `SMTP_SECURE=true` (implicit TLS) or `SMTP_PORT=587` with `SMTP_SECURE=false` (STARTTLS).
    `SMTP_SECURE` accepts only the exact strings `true` or `false`.
  - **Resend**: set `EMAIL_DRIVER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM` (a verified sender
    on your Resend domain).
  - Optional: `EMAIL_TIMEOUT_MS` (default `10000`) bounds SMTP/Resend delivery requests.
  Replace every placeholder in `deploy/env.production`; never commit real credentials.
- The API reads optional S3 settings (`S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`) from the env file. The backup container uses the AWS CLI, so it reads
  `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` or an IAM role.

## 3. Build and start

Run from the repository root:

```powershell
docker compose -f docker-compose.prod.yml --env-file deploy/env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file deploy/env.production ps
```

On a fresh `propnexa_pgdata` volume, PostgreSQL runs `db/schema.sql` during initialization. For
an existing deployment, take a backup first and apply the additive migration files in
`db/migrations/` in order with `psql` **before** rebuilding/restarting the API so the new code
never starts against an older schema:

```powershell
# 1. Trigger an encrypted backup (or take your own pg_dump backup) before schema changes.
docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec backup `
  /usr/local/bin/backup-postgres.sh

# 2. Apply the migration(s) before restarting API containers.
Get-Content db/migrations/20261227_email_otp_verification.sql -Raw |
  docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec -T postgres `
    psql -U propnexa -d propnexa -v ON_ERROR_STOP=1

# 3. Rebuild and restart the stack.
docker compose -f docker-compose.prod.yml --env-file deploy/env.production up -d --build
```

The migration files are additive and idempotent, so re-running one is safe. `apply-schema.js`
runs the full `db/schema.sql` and is intended for fresh databases only.

Verify routing and health through Caddy:

```powershell
Invoke-RestMethod https://propnexa.example.com/api/v1/health
```

OpenAPI docs are intentionally disabled when `NODE_ENV=production`.

Caddy stores issued certificates in the `caddy_data` volume and redirects HTTP to HTTPS
automatically. Only Caddy publishes host ports; PostgreSQL, API and web stay on the internal
Compose network.

## 4. Encrypted S3 backups

The `backup` service runs once on start (`BACKUP_RUN_ON_START=true`) and then every
`BACKUP_INTERVAL_SECONDS` (default `86400`). Each cycle:

1. Takes a consistent custom-format `pg_dump` (`--no-owner --no-privileges`).
2. Encrypts it client-side with AES-256-CBC + PBKDF2-SHA256 (`BACKUP_ENCRYPTION_KEY`) and
   removes the plaintext dump immediately.
3. Uploads to
   `s3://${BACKUP_S3_BUCKET}/${BACKUP_S3_PREFIX}/${PGDATABASE}_<UTC timestamp>.dump.enc`.
4. Deletes backup objects matching `*.dump.enc` older than `BACKUP_RETENTION_DAYS` under the
   prefix when that value is greater than `0`.

Watch logs or trigger a backup manually:

```powershell
docker compose -f docker-compose.prod.yml --env-file deploy/env.production logs -f backup
docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec backup `
  /usr/local/bin/backup-postgres.sh
```

### Restore drill

Set the passphrase locally from the secrets manager, then download, decrypt and restore into a
scratch database before ever relying on a backup:

```powershell
$env:BACKUP_ENCRYPTION_KEY = '<same passphrase used by the backup service>'

aws s3 cp s3://propnexa-db-backups/postgres/production/propnexa_<timestamp>.dump.enc .\restore.dump.enc
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -md sha256 `
  -in .\restore.dump.enc -out .\restore.dump -pass env:BACKUP_ENCRYPTION_KEY

docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec -T postgres `
  psql -U propnexa -d postgres -v ON_ERROR_STOP=1 `
  -c "DROP DATABASE IF EXISTS propnexa_restore_drill;" `
  -c "CREATE DATABASE propnexa_restore_drill OWNER propnexa;"
docker compose -f docker-compose.prod.yml --env-file deploy/env.production cp `
  .\restore.dump postgres:/tmp/restore.dump
docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec -T postgres `
  pg_restore -U propnexa -d propnexa_restore_drill --no-owner --exit-on-error /tmp/restore.dump
```

To restore over the live database, stop `api` and `web` first and use a fresh/recreated
database so immutable tables and triggers are restored cleanly. Remove plaintext dumps after the
drill:

```powershell
Remove-Item -LiteralPath .\restore.dump, .\restore.dump.enc -Force
docker compose -f docker-compose.prod.yml --env-file deploy/env.production exec postgres `
  rm -f /tmp/restore.dump
```

## 5. Operations

- **Updates:** Take a backup, apply any new additive `db/migrations/*.sql` files with `psql`
  before restarting the API, then run
  `docker compose -f docker-compose.prod.yml --env-file deploy/env.production up -d --build`.
- **Logs:** `docker compose -f docker-compose.prod.yml --env-file deploy/env.production logs -f api web caddy backup`.
- **Secrets:** rotate JWT/pepper/encryption keys and database passwords in `deploy/env.production`
  through a documented procedure; never commit that file.
- **Rate limiting:** API throttling uses PostgreSQL-backed `rate_limit_buckets`; Express
  `trust proxy` is set from `TRUST_PROXY` to the exact reverse-proxy hop count (default `1`
  behind Caddy; never `true`). Review the reverse-proxy/throttling notes in `README.md` before
  scaling or exposing sensitive endpoints at high volume.
- **Host backup script:** `deploy/backup-db.sh` runs on the host (requires `pg_dump`), writes
  custom-format dumps to `BACKUP_LOCAL_DIR` (default `var/backups`), retains them for
  `BACKUP_LOCAL_RETENTION_DAYS` days (default `7`), and uploads with `rclone` only when
  `BACKUP_RCLONE_REMOTE` is set.
- **Backups:** test restores regularly and monitor backup logs/age; losing the S3 bucket or
  encryption passphrase means losing recoverability.
