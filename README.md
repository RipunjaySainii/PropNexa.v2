# DealKarta

DealKarta is a real estate partner marketplace for builders, freelancers and dealers. It covers
partner onboarding and KYC, live project discovery, state-aware RERA disclosure, per-project lead
deduplication with a builder SLA, commission mandates, booking-verified tier locking, and an
append-only commission ledger.

## Stack & Repository Layout

- **Monorepo:** pnpm workspaces (`apps/api`, `apps/web`, `packages/shared`)
- **Backend:** NestJS modular monolith under `/api/v1`, Drizzle ORM `0.45.4` + `pg`, PostgreSQL 17
- **Frontend:** Next.js 16 App Router (route groups `(public)`, `(auth)`, `(partner)`, `(builder)`,
  `(admin)`), Tailwind CSS v4, shadcn-style UI primitives
- **Local dev stubs:** `LocalDiskStorageAdapter` writing to `./var/uploads`; console OTP sender.
  No paid third-party API keys are required for local development.

```
apps/
  api/         NestJS API, Drizzle schema, seed/reset scripts, unit + E2E tests
  web/         Next.js App Router application
packages/
  shared/      Shared Zod schemas, DTO types, BigInt money/bps math
db/
  schema.sql   Canonical PostgreSQL schema and triggers
docs/
  SPEC.md      Product/technical specification
  API.md       Endpoint contracts
  PROMPTS.md   Milestone build prompts
docker-compose.yml   Local PostgreSQL 17 on 127.0.0.1:55432
```

## Core invariants

These are enforced in code, schema constraints/triggers and the E2E suite:

- Money is stored as `BIGINT` paise (`1 INR = 100 paise`); rates are integer basis points
  (`7.5% = 750 bps`). Currency math uses shared `BigInt` helpers, never JS floats.
- There is no mutable wallet balance: balances derive strictly from append-only
  `commission_ledger_entries`.
- `lead_commercial_terms`, `commission_ledger_entries`, `lead_status_history` and `audit_logs`
  reject `UPDATE`/`DELETE` at the database level; `otp_challenges` and `buyer_consents` are also
  append-only/immutable audit evidence.
- Duplicate leads are blocked per project (`uq_active_lead_per_project_buyer`) with a 48-hour
  builder response SLA and 60-day protection from acceptance.
- Partner tier locks permanently at `BOOKING_VERIFIED` onto `bookings.locked_*`.
- All auth, RBAC, tenant scoping, dedupe and commission logic lives in NestJS; Next.js Server
  Actions contain no business logic.
- Public `/api/v1/public/projects*` responses strip commission/mandate fields server-side.
- `OPS_ADMIN` and `SUPER_ADMIN` routes require TOTP MFA (`mfa_verified: true`).
- No single RERA regex is hardcoded across states; no fake testimonials or fabricated stats are
  shown on public pages.

## Prerequisites

- **Node.js 24.x** (or 26.x) with Corepack
- **pnpm 12.30.1** (pinned via `packageManager`). Always run pnpm commands as `corepack pnpm ...`
  and avoid a stale global `pnpm` shim. On Windows, a broken `%APPDATA%\npm\pnpm.ps1` can exit
  silently with code `0` without running anything — if that happens, use `corepack pnpm` for every
  command below (or repair/replace the shim with `corepack enable`).
- **Docker Desktop** (or any Docker Compose v2 runtime) for the local PostgreSQL container
- Optional: PostgreSQL client tools (`psql`, `pg_dump`, `pg_restore`) on the host. Container
  equivalents are used in the backup drill below.

## Quick start (local development)

All commands are PowerShell-compatible and run from the repository root.

### 1. Install dependencies

```powershell
corepack pnpm install
```

### 2. Create the environment file

```powershell
Copy-Item .env.example .env
```

For local development the defaults in `.env.example` work as-is. **Before any shared or production
environment, replace every placeholder secret** (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`,
`PHONE_HASH_PEPPER`, `FIELD_ENCRYPTION_KEY`) with high-entropy values. `FIELD_ENCRYPTION_KEY` must
be base64-encoded 32 bytes, e.g.:

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

### 3. Start PostgreSQL

```powershell
docker compose up -d
docker compose ps
```

This starts `postgres:17.12` as container `propnexa-postgres`, publishes it on
`127.0.0.1:55432`, and runs a health check. On a **fresh** volume the container also executes
`db/schema.sql` via `/docker-entrypoint-initdb.d/01-schema.sql`.

### 4. Apply the schema (idempotent)

Whenever the schema changes, or if the container already had an existing volume:

```powershell
corepack pnpm db:apply
```

This applies `db/schema.sql` in a single transaction to the database in `DATABASE_URL`
(`propnexa` by default).

### 5. Seed demo data

```powershell
corepack pnpm db:seed
```

Seeding is idempotent (existing rows are left in place). To start from a clean slate
**destructively**, use `corepack pnpm db:reset` to drop/recreate `propnexa` and apply `db/schema.sql`,
then `corepack pnpm db:seed`.

### 6. Run the API and web app

Open two terminals from the repository root:

```powershell
# Terminal 1 — API on http://localhost:4000/api/v1
corepack pnpm --filter @propnexa/api dev

# Terminal 2 — Web on http://localhost:3000
corepack pnpm --filter @propnexa/web dev
```

Verify the API is healthy:

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
```

Healthy responses return `200` with:

```json
{
  "status": "ok",
  "uptimeSeconds": 12,
  "database": { "status": "up", "latencyMs": 1 },
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

If the database ping fails, the endpoint returns `503` with `status: "degraded"` and
`database: { "status": "down" }` without leaking internals.

### Production-style local run

```powershell
corepack pnpm build
corepack pnpm --filter @propnexa/api start
corepack pnpm --filter @propnexa/web start
```

`NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_SITE_URL` are inlined into the Next.js build, so set
them in `.env` (or the build environment) **before** building `apps/web`.

## Environment variables

Root `.env` is read by both the API and Next.js at build/runtime (existing process env wins).

| Variable | Required | Default / example | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | no | `development` | `development`, `test`, or `production` |
| `DATABASE_URL` | yes | `postgresql://propnexa:propnexa_dev@localhost:55432/propnexa` | Primary PostgreSQL connection |
| `TEST_DATABASE_URL` | for E2E | `postgresql://propnexa:propnexa_dev@localhost:55432/propnexa_test` | Local loopback DB; E2E global setup creates/resets/seeds it |
| `PORT` | no | `4000` | API listen port |
| `CORS_ORIGIN` | no | `http://localhost:3000` | Comma-separated exact origins; wildcards and paths are rejected |
| `TRUST_PROXY` | no | `1` | Exact number of trusted reverse-proxy hops (bounded integer; never `true`/wildcards) |
| `JWT_ACCESS_SECRET` | yes | — | ≥ 32 chars; rotate in production |
| `JWT_REFRESH_SECRET` | yes | — | ≥ 32 chars; rotate in production |
| `JWT_ACCESS_TTL` | no | `15m` | `s`/`m`/`h`/`d` duration |
| `JWT_REFRESH_TTL_DAYS` | no | `30` | Refresh token lifetime in days |
| `PHONE_HASH_PEPPER` | yes | — | ≥ 32 chars; HMAC pepper for phone number hashes |
| `FIELD_ENCRYPTION_KEY` | yes | — | Base64-encoded 32 bytes for AES-GCM field encryption |
| `STORAGE_DRIVER` | no | `local` | `local` or `s3` |
| `LOCAL_UPLOAD_DIR` | no | `./var/uploads` | Used when `STORAGE_DRIVER=local`; adapter blocks path traversal |
| `S3_REGION` | if `s3` | e.g. `ap-south-1` | Required when `STORAGE_DRIVER=s3` |
| `S3_BUCKET` | if `s3` | e.g. `propnexa-private-documents` | Required when `STORAGE_DRIVER=s3`; keep private (SSE-S3 applied) |
| `S3_ENDPOINT` | no | e.g. `https://s3.ap-south-1.amazonaws.com` | Optional custom/S3-compatible endpoint |
| `S3_FORCE_PATH_STYLE` | no | `false` | `true` for path-style endpoints (MinIO/LocalStack) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | no | — | Optional static credentials; must be provided together. Otherwise the default AWS credential chain is used |
| `OTP_DRIVER` | no | `console` | `console` (dev/test only), `msg91`, `fast2sms`, or `whatsapp` |
| `ALLOW_CONSOLE_OTP` | no | `false` | Must be explicitly `true` to allow `OTP_DRIVER=console` when `NODE_ENV=production` (logs a loud warning) |
| `OTP_HTTP_TIMEOUT_MS` | no | `10000` | AbortController timeout for provider OTP HTTP requests |
| `MSG91_AUTH_KEY` / `MSG91_TEMPLATE_ID` | if `msg91` | — | Required for `OTP_DRIVER=msg91` (`MSG91_API_URL` optional) |
| `FAST2SMS_API_KEY` | if `fast2sms` | — | Required for `OTP_DRIVER=fast2sms` (`FAST2SMS_API_URL` optional) |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_TEMPLATE_NAME` | if `whatsapp` | — | Required for WhatsApp Cloud API (`WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_API_VERSION`, `WHATSAPP_API_URL` optional) |
| `RATE_LIMIT_AUTH_LIMIT` / `RATE_LIMIT_AUTH_TTL_SECONDS` | no | `60` / `60` | Auth route bucket (per IP) |
| `RATE_LIMIT_AUTH_SENSITIVE_LIMIT` / `RATE_LIMIT_AUTH_SENSITIVE_TTL_SECONDS` | no | `10` / `60` | Sensitive auth endpoints (login/register/OTP) |
| `RATE_LIMIT_INQUIRY_LIMIT` / `RATE_LIMIT_INQUIRY_TTL_SECONDS` | no | `20` / `600` | `/public/inquiries` bucket, in addition to in-memory per-IP (20 / 10 min) and per-phone (5 / 10 min) limits in `InquiriesService` (also per-instance) |
| `RATE_LIMIT_CONSENT_OTP_LIMIT` / `RATE_LIMIT_CONSENT_OTP_TTL_SECONDS` | no | `10` / `600` | Consent OTP requests, in addition to DB-backed limits |
| `NEXT_PUBLIC_API_BASE_URL` | yes for web | `http://localhost:4000/api/v1` | Required by `next.config.ts`; baked into the browser bundle |
| `NEXT_PUBLIC_SITE_URL` | no | `http://localhost:3000` | Canonical origin used for `metadataBase`, canonical URLs, `sitemap.xml` and `robots.txt` |

> **Rate-limit storage:** throttling uses `@nestjs/throttler`'s in-memory store, which is per
> process, and `InquiriesService` also tracks per-IP/per-phone windows in in-memory maps (both are
> per-instance). Only `ConsentOtpService` is DB-backed across instances (consent OTP limits
> persisted via `otp_challenges`). For multi-instance deployments, back throttler/InquiriesService
> with a shared store (e.g. Redis or PostgreSQL) or enforce limits at the edge/load balancer as
> well.

## Demo credentials (from `pnpm db:seed`)

All seeded users share the password **`PropNexa@Seed2026!`**. Admin accounts must additionally
complete TOTP verification using their seeded TOTP secret.

| Email | Role | Notes | TOTP secret |
| --- | --- | --- | --- |
| `super.admin@seeded.propnexa.local` | `SUPER_ADMIN` | Full operations console | `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` |
| `ops.admin@seeded.propnexa.local` | `OPS_ADMIN` | Operations queues | `KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU` |
| `builder.ncr@seeded.propnexa.local` | `BUILDER_USER` | Owns the NCR projects | — |
| `builder.gujarat@seeded.propnexa.local` | `BUILDER_USER` | Owns the Gujarat projects | — |
| `partner.a@seeded.propnexa.local` | `PROPERTY_CONSULTANT` | Standard partner, approved KYC | — |
| `partner.b@seeded.propnexa.local` | `DEALER_ADMIN` | Gold partner with 3 verified bookings | — |
| `partner.c@seeded.propnexa.local` | `INDIVIDUAL_FREELANCER` | Pending KYC (cannot submit leads until approved) | — |

Seeded projects:

| Slug | Builder | Status |
| --- | --- | --- |
| `seeded-gurugram-residential-heights` | NCR | LIVE |
| `seeded-noida-commercial-sco` | NCR | LIVE |
| `seeded-dholera-plotted-development` | Gujarat | LIVE |
| `seeded-ahmedabad-villa-community` | Gujarat | LIVE |
| `seeded-sohna-pending-review` | NCR | PENDING_REVIEW (hidden from public endpoints) |

Seed data also includes leads in several states (submitted, accepted, rejected, booked, disputed),
buyer consents, locked commercial terms, bookings with tier-locked snapshots, append-only ledger
entries (estimated, reversal, approved, TDS, paid) and an open dispute for exercising the admin
queues.

## Testing & verification

```powershell
# Unit tests (shared package + API, no database needed)
corepack pnpm test

# Full E2E suite (requires Postgres on 127.0.0.1:55432; auto resets/seeds propnexa_test)
corepack pnpm test:e2e

# Invariant/tenant-isolation suite only
corepack pnpm --filter @propnexa/api exec vitest run --config vitest.e2e.config.ts test/invariants.e2e-spec.ts

# Security-hardening suite only
corepack pnpm --filter @propnexa/api exec vitest run --config vitest.e2e.config.ts test/security-hardening.e2e-spec.ts

# Production builds
corepack pnpm --filter @propnexa/shared build
corepack pnpm --filter @propnexa/api build
corepack pnpm --filter @propnexa/web build

# Web typecheck only
corepack pnpm --filter @propnexa/web typecheck
```

Useful database scripts:

- `corepack pnpm db:apply` — apply `db/schema.sql` to `propnexa`
- `corepack pnpm db:reset` — **drop and recreate** `propnexa`, then apply the schema
- `corepack pnpm db:seed` — seed demo data into `propnexa`
- `corepack pnpm db:reset:test` / `corepack pnpm db:seed:test` — same operations against `propnexa_test`
- `corepack pnpm leads:expire` — run the lead-expiry job once (builds API then executes it)

The E2E suite (`apps/api/test/invariants.e2e-spec.ts`, `security-hardening.e2e-spec.ts`,
`auth-rbac-mfa.e2e-spec.ts`, `milestone2/3/4.e2e-spec.ts`, `schema-invariants.e2e-spec.ts`) runs
serially against the local `TEST_DATABASE_URL` and resets + reseeds between suites.

## Backup & restore drill (`pg_dump` / `pg_restore`)

The commands below were validated end-to-end against the local Docker container: dump `propnexa`,
restore into a scratch database, compare row counts, then clean up.

```powershell
# 1. Custom-format dump of the propnexa database
docker exec propnexa-postgres pg_dump -U propnexa -d propnexa -Fc -f /tmp/propnexa_backup.dump

# 2. Copy the dump out of the container (optional offsite step)
docker cp propnexa-postgres:/tmp/propnexa_backup.dump .\propnexa_backup.dump

# 3. Create a scratch database for the restore drill
docker exec propnexa-postgres psql -U propnexa -d postgres -v ON_ERROR_STOP=1 `
  -c "DROP DATABASE IF EXISTS propnexa_restore_drill;" `
  -c "CREATE DATABASE propnexa_restore_drill OWNER propnexa;"

# 4. Restore into the scratch database
docker cp .\propnexa_backup.dump propnexa-postgres:/tmp/propnexa_restore.dump
docker exec propnexa-postgres pg_restore -U propnexa -d propnexa_restore_drill --no-owner --exit-on-error /tmp/propnexa_restore.dump

# 5. Verify restored data (compare against the source)
docker exec propnexa-postgres psql -U propnexa -d propnexa -tAc "select count(*) from users;"
docker exec propnexa-postgres psql -U propnexa -d propnexa_restore_drill -tAc "select count(*) from users;"

# 6. Clean up the drill artifacts
docker exec propnexa-postgres psql -U propnexa -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE propnexa_restore_drill;"
docker exec propnexa-postgres rm -f /tmp/propnexa_backup.dump /tmp/propnexa_restore.dump
Remove-Item -LiteralPath .\propnexa_backup.dump -Force
```

To restore over the live database, stop the API first and run `pg_restore` against `propnexa` with
`--clean --if-exists` (or drop/recreate the database). For production, take scheduled dumps or use
managed PostgreSQL point-in-time recovery, store dumps encrypted offsite, and test restores
regularly. If `pg_dump`/`pg_restore` are installed on the host, you can use them directly with
`postgresql://propnexa:propnexa_dev@localhost:55432/propnexa`.

## Production & security operations notes

- **Deployment:** See `docs/DEPLOYMENT.md` for the production Compose stack
  (`docker-compose.prod.yml`), Caddy TLS reverse proxy, API/web Docker images, and encrypted S3
  database backups.
- **Host backups:** `deploy/backup-db.sh` runs `pg_dump -Fc`, keeps 7 days locally under
  `var/backups` (`BACKUP_LOCAL_RETENTION_DAYS`), and uploads with `rclone` when
  `BACKUP_RCLONE_REMOTE` is set. Make it executable on Linux (`chmod +x deploy/backup-db.sh`;
  Git index mode `100755`).
- **Secrets:** Use a secrets manager or platform-injected env vars. Never ship the `.env.example`
  values. Rotate JWT secrets and encryption/pepper keys with a documented migration plan.
- **TLS & cookies:** Terminate TLS in front of the web app and API. Keep the refresh cookie
  `HttpOnly`; enforce HTTPS-only origins in `CORS_ORIGIN`.
- **S3 storage:** Set `STORAGE_DRIVER=s3` with `S3_REGION` and `S3_BUCKET`. The adapter writes with
  SSE-S3 and never public-read ACLs; prefer an IAM role/task role over static keys. Keep the bucket
  private with Block Public Access and a least-privilege policy scoped to the bucket prefix.
- **Uploads:** Uploads are size-limited and validated by MIME magic bytes (not just client
  `Content-Type`); local storage resolves paths inside `LOCAL_UPLOAD_DIR` and rejects traversal.
- **Headers & limits:** Helmet security headers are enabled; CORS is an exact-origin allowlist;
  `/auth/*`, `/public/inquiries` and consent OTP issuance are rate-limited via
  `@nestjs/throttler`. The throttler uses an in-memory store keyed per process, so limits are
  **single-instance only**; for horizontal scaling use a shared throttler store (e.g. Redis) or
  enforce equivalent limits at the edge/load balancer. Only `ConsentOtpService` is DB-backed
  across instances (its consent OTP limits are persisted via `otp_challenges` and remain
  authoritative); both `@nestjs/throttler` and `InquiriesService` (per-IP 20 / 10 min, per-phone
  5 / 10 min) use in-memory per-instance maps until moved to a shared store such as Redis or
  PostgreSQL.
- **Reverse proxies (`trust proxy`):** Throttling and audit records key off Express `req.ip`.
  `TRUST_PROXY` sets Express `trust proxy` at bootstrap to an exact integer hop count (default `1`
  for the single Caddy proxy in `docker-compose.prod.yml`; use `0` when clients connect directly).
  It is validated as a bounded integer and never accepts blanket `true` or wildcards, which would
  let clients spoof `X-Forwarded-For`. Terminate TLS at the proxy with `CORS_ORIGIN` using the
  public HTTPS origins.
- **Health checks:** Point load balancer/orchestrator liveness/readiness probes at
  `GET /api/v1/health` (returns `503` when the DB is unreachable). Graceful shutdown hooks are
  enabled in `main.ts`.
- **Encrypted media/documents:** KYC and project documents are served only through authenticated,
  tenant-scoped API routes; KYC files are additionally access-controlled by ownership.

## Security checklist before live pilot (external / legal sign-off)

The following items require accounts, vendors or professional sign-off outside this repository:

- [ ] **SMS / OTP DLT:** Register entity, sender ID and DLT-approved templates for login and buyer
      consent OTPs; select `OTP_DRIVER=msg91` or `fast2sms` (or `whatsapp` with an approved
      template), store provider credentials in a secrets manager, and never enable
      `ALLOW_CONSOLE_OTP` in production beyond an explicit temporary staging verification.
- [ ] **AWS S3 bucket policy:** Create a private bucket in the chosen region, enable Block Public
      Access, default encryption, versioning and access logging; attach a least-privilege IAM
      policy (put/get/head/delete on the documents prefix only) and verify lifecycle/retention
      rules for KYC documents.
- [ ] **WhatsApp Business provider:** Select and contract a WhatsApp Business Solution Provider
      (Meta Cloud API or BSP), complete business verification and template approval, and wire the
      notification delivery adapter with opt-in/consent handling.
- [ ] **RERA legal review:** Have counsel confirm state-specific RERA display, QR/ad disclosure
      rules and grievance-officer details for HR, DL, UP and GJ; validate that no single RERA regex
      is assumed and that each state's format/authority fields are configured correctly.
- [ ] **CA sign-off (GST/TDS):** Chartered accountant review of commission invoices, GST treatment
      and place of supply, TDS/TCS thresholds and rates, ledger bucket posting rules, and the
      commission policy/legal pages before any real payouts.
- [ ] **Privacy & consent (DPDP Act):** Legal review of privacy policy, terms, grievance policy and
      buyer consent language; confirm consent artifact retention and data-subject request handling.
- [ ] **Operations access:** Provision unique admin accounts (no shared logins) with TOTP enrolled,
      per-user super-admin TOTP secrets stored in a secrets manager, audit-log monitoring and
      documented break-glass procedures.
- [ ] **Infrastructure hardening:** TLS, WAF/edge rate limiting, shared rate-limit store, automated
      encrypted database backups with restore drills, log retention, and uptime/error alerting.
