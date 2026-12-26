# DealKarta — 5 Phased Prompts for Antigravity (`PROMPTS.md`)

**How to use:** Drop `SPEC.md`, `API.md`, `PROMPTS.md`, and `db/schema.sql` into your empty `propnexa/` repo folder. Paste **one prompt at a time** into Antigravity. Do NOT move to the next prompt until the verification checklist passes cleanly.

---

## Prompt 1 — Monorepo, Database Schema, Seed Script & Auth/RBAC/MFA

> Read `docs/SPEC.md`, `docs/API.md`, and `db/schema.sql` thoroughly before writing code.
>
> **Milestone 1 Goal:** Scaffold the monorepo and deliver working database, seed data, authentication, RBAC, and mandatory admin TOTP MFA.
>
> **Tasks:**
> 1. Create the pnpm monorepo layout from `docs/SPEC.md`: `apps/api` (NestJS 12), `apps/web` (Next.js 16 App Router + Tailwind CSS v4 + shadcn/ui), `packages/shared` (shared zod schemas, enums, error codes, BigInt paise/bps helpers), `docker-compose.yml` (PostgreSQL 17), and `.env.example`.
> 2. Pin `drizzle-orm@0.45.4` and `drizzle-kit@0.31.11` (do NOT install RC versions). Mirror `db/schema.sql` accurately in `apps/api/src/db/schema.ts` and keep `db/schema.sql` runnable directly on a clean Postgres database via a migration/init script (ensuring all triggers, CHECK constraints, composite FKs, and partial unique indexes are created!).
> 3. Implement `packages/shared` helpers: E.164 phone normalization, BigInt `mulBps()` math (no floats), and standard error code constants.
> 4. Implement `StorageAdapter` (local disk `./var/uploads`) and `OtpSender` (console log printer) interfaces in `apps/api/src/adapters/`.
> 5. Implement the `auth` module per `docs/API.md`: partner registration, password hashing (`argon2`/`bcrypt`), OTP send/verify with rate limiting, short-lived JWT access token + rotating `HttpOnly` refresh cookie, and mandatory `otplib` TOTP MFA for `OPS_ADMIN` / `SUPER_ADMIN` (`mfa_verified` claim guard).
> 6. Implement centralized `audit_logs` service and global exception filter emitting the exact error envelope from `docs/API.md`.
> 7. Create the idempotent seed script (`pnpm db:seed`) described in Section 6 of `docs/SPEC.md` and print dev login credentials cleanly to stdout.
> 8. Build a minimal `apps/web` shell with DealKarta tokens (`#10243A` navy, `#16A078` emerald, `#F5F7FA` bg, Inter font, `tabular-nums`), `/login`, `/register`, and `/admin/mfa`. Zero business logic in Next.js Server Actions.
>
> **Do NOT build** public catalog pages, lead submission, builder portal, or commission ledger yet.
>
> **Verification required before finishing:**
> - Spin up Postgres, apply `db/schema.sql`, and run `pnpm db:seed` twice (prove idempotency).
> - Confirm `psql` shows the partial unique index `uq_active_lead_per_project_buyer` and all immutability triggers.
> - Run automated checks proving: admin cannot access a protected `/admin/ping` route before TOTP verification; partner cannot access `/admin/*`; invalid refresh token fails cleanly.
> - Confirm `pnpm build` passes for both `apps/api` and `apps/web`.

---

## Prompt 2 — Onboarding Queues, Projects, Versioned Mandates & Public SEO Site

> Read `docs/SPEC.md` and `docs/API.md` again. Keep Milestone 1 working without breaking existing tests.
>
> **Milestone 2 Goal:** Complete partner KYC, builder onboarding, project inventory with state-flexible RERA + versioned mandates, and the public SEO marketing site.
>
> **Tasks:**
> 1. Backend modules: `reference`, `files`, `partners` (profile + KYC submit + tier read), `builders` (profile + projects + units + media), `mandates` (admin-versioned mandate creation — never mutates existing versions!), `inquiries`, and `admin` approval queues (`partners`, `builders`, `projects`, `inquiries`, `compliance/expiring`).
> 2. Enforce the RERA gate (`RERA_REQUIRED` error on non-exempt submit/approve without `rera_registration_number`). Support Gujarat Order 108 fields (`rera_short_code`, `rera_qr_storage_key`, `rera_portal_url`) without hardcoding one regex across states.
> 3. Enforce strict server-side projection on `GET /api/v1/public/projects` and `GET /api/v1/public/projects/:slug` — verify commercial mandate fields (`builder_commission_bps`, `base_platform_retention_bps`, `qualifying_event`) are completely absent from JSON responses.
> 4. Frontend `(public)` pages in `apps/web` matching `docs/SPEC.md` design tokens (modern proptech aesthetic, no fake testimonials/stats):
>    - `/` (Hero: *"Your Real Estate Business Starts Here."*, project search bar, benefits, how-it-works flow, featured verified projects, separate CTAs for freelancers/dealers/builders)
>    - `/projects` (SSR filterable catalog: city, category, possession status, budget) & `/projects/[slug]` (units, approved public media, Gujarat RERA Order 108 QR card when applicable, gated "Login as approved partner to view commission terms" callout)
>    - `/how-it-works`, `/become-a-freelancer`, `/join-as-dealer`, `/partner-with-us`, `/about`, `/legal/terms`, `/legal/privacy`, `/legal/commission-policy`, `/legal/grievance` (all inquiry forms wired to `POST /api/v1/public/inquiries`).
> 5. Frontend KYC upload/profile screens under `(partner)/partner/profile`, project CRUD under `(builder)/builder/projects`, and approval queues under `(admin)/admin/{partners,builders,projects,mandates,compliance}`.
>
> **Do NOT build** lead submission, booking verification, or ledger entries yet.
>
> **Verification required before finishing:**
> - Add tests verifying: public `/public/projects/:slug` JSON never leaks any commission/mandate key; unapproved partner gets `403 PARTNER_KYC_REQUIRED` on `/partner/projects`; creating a new mandate version closes the old row and preserves its original bps values; file download rejects unauthorized cross-tenant callers.
> - Confirm `pnpm build` and all tests pass.

---

## Prompt 3 — Lead Engine, Buyer Consent OTP, Snapshot & Builder Portal

> Read `docs/SPEC.md` and `docs/API.md` again. Keep Milestones 1–2 passing.
>
> **Milestone 3 Goal:** Implement the core DealKarta marketplace loop — atomic lead registration with DPDP buyer consent OTP, immutable term snapshot, builder inbox/SLA/milestones, and disputes.
>
> **Tasks:**
> 1. Backend modules: `leads`, `disputes`, `notifications` (in-app + console stub), and a lightweight SLA/protection expiry checker command/service.
> 2. Implement `POST /api/v1/partner/leads/consent-otp` and `POST /api/v1/partner/leads` inside **one PostgreSQL transaction**:
>    - Verify approved partner KYC, live project, active mandate for chosen route.
>    - Atomically verify and consume `BUYER_CONSENT` OTP challenge matching normalized E.164 phone.
>    - Compute `buyer_phone_hash = HMAC-SHA256(PHONE_HASH_PEPPER, e164)`.
>    - Set `is_same_builder_existing_lead` soft warning flag (do NOT block cross-project leads for the same builder).
>    - Insert `leads` (catching PG `23505` from `uq_active_lead_per_project_buyer` → `409 DUPLICATE_ACTIVE_LEAD`).
>    - Insert immutable `buyer_consents`, immutable `lead_commercial_terms` snapshot, `lead_status_history`, and `audit_logs`.
> 3. Builder portal endpoints (`accept`, `reject` with mandatory reason, `milestone` `ACCEPTED -> SITE_VISIT -> NEGOTIATION`, scoped strictly to `builder_members.builder_id`).
> 4. Partner lead UI (`/partner/projects` commercial route chooser, `/partner/leads` registration modal with mocked OTP flow + mobile-friendly 375px layout, `/partner/leads/[id]` showing locked commercial snapshot & status timeline, `/partner/support` disputes/tickets).
> 5. Builder inbox UI (`/builder/dashboard`, `/builder/leads` with SLA countdown, same-builder warning badge, consent timestamp badge, accept/reject/milestone actions).
> 6. Admin lead & dispute resolution UI (`/admin/leads`, `/admin/disputes`).
>
> **Verification required before finishing:**
> - Automated test: fire **5 concurrent** lead registrations with the same buyer phone & project → prove **exactly 1 succeeds** and 4 return `409 DUPLICATE_ACTIVE_LEAD`.
> - Automated test: submit lead under `350 bps` mandate, publish new mandate version `450 bps`, assert old lead's `lead_commercial_terms` still reads `350 bps` and direct SQL `UPDATE` on `lead_commercial_terms` throws an exception.
> - Automated test: cross-project lead for the same builder succeeds with `is_same_builder_existing_lead = true`.
> - Automated test: rejected lead frees the unique slot for re-submission.
> - Confirm `pnpm build` and all tests pass.

---

## Prompt 4 — Bookings, Tier Lock Snapshot, Append-Only Ledger & Payout Statements

> Read `docs/SPEC.md` and `docs/API.md` again. Keep Milestones 1–3 passing.
>
> **Milestone 4 Goal:** Build bookings, the immutable tier lock at `BOOKING_VERIFIED`, the append-only commission ledger, manual UTR payout recording, CSV statements, and dashboards.
>
> **Tasks:**
> 1. Backend modules: `bookings`, `ledger`, and `admin` audit/dashboard endpoints.
> 2. Builder `POST /api/v1/builder/bookings`: creates booking (`SUBMITTED`), moves lead → `BOOKED`, appends provisional `ESTIMATED` ledger entry with deterministic `idempotency_key`.
> 3. Admin `POST /api/v1/admin/bookings/:id/verify` inside one locked DB transaction (`SELECT ... FOR UPDATE`):
>    - Count partner's strictly prior `VERIFIED` non-cancelled bookings in trailing 90 days (excluding current booking).
>    - Resolve tier (`STANDARD` 1000 bps / `GOLD` 750 bps / `PLATINUM` 500 bps; `0` for `DIRECT`; honor `tier_discounts_allowed`).
>    - Compute exact BigInt paise math (`gross`, `platformShare`, `partnerGrossShare`).
>    - Persist `bookings.locked_*` + `tier_locked_at`.
>    - Append ledger adjustment/approval rows with `idempotency_key` (never UPDATE or DELETE existing rows).
>    - Update `partner_profiles.current_tier_cache` (display cache only) and write `audit_logs`.
> 4. Admin `POST /api/v1/admin/bookings/:id/cancel`: flips status to `CANCELLED`, appends negative reversing `CANCELLATION`/`REVERSAL` rows referencing `reverses_entry_id`. Does NOT claw back unrelated verified bookings.
> 5. Admin `POST /api/v1/admin/ledger/entries` for `RECEIVED_FROM_BUILDER`, `TDS_DEDUCTION`, `GST_COMPONENT`, `PAID_TO_PARTNER` (mandatory `paymentUtrReference` + `invoiceReference`), and `ADJUSTMENT`.
> 6. Partner `/partner/earnings` (summary derived strictly from `v_partner_commission_summary`, transaction table, `GET /partner/ledger/export.csv` download button) and `/partner/dashboard` (KPIs + rolling 90-day tier progress meter).
> 7. Admin `/admin/ledger`, `/admin/audit`, and `/admin/dashboard` with full filterable tables.
>
> **Verification required before finishing:**
> - Test exact blueprint math: ₹1 Cr (`1_000_000_000n` paise), `350 bps` Platform → Standard (`₹3,15,000` partner / `₹35,000` platform), Gold (`₹3,23,750` / `₹26,250`), Platinum (`₹3,32,500` / `₹17,500`); Direct `250 bps` → `₹2,50,000` partner / `₹0` platform.
> - Test tier lock timing: partner with 3 prior verified bookings verifies booking #4 → locked at `750 bps` even if a later cancellation drops count to 2 (booking #4 stays `750 bps` forever!).
> - Test ledger immutability: duplicate `idempotency_key` rejected with `409`; SQL `UPDATE`/`DELETE` on `commission_ledger_entries` fails; cancelling a booking appends negative reversal and zeroes net receivable cleanly.
> - Confirm `pnpm build` and all tests pass.

---

## Prompt 5 — Security Audit, Invariant Test Suite, E2E Polish & Deployment Prep

> Read `docs/SPEC.md` and `docs/API.md` and inspect the full codebase across `apps/api` and `apps/web`.
>
> **Milestone 5 Goal:** Harden security, verify every invariant end-to-end, polish responsive UX, and prepare clean production/deployment documentation.
>
> **Tasks:**
> 1. Add a dedicated invariant & tenant-isolation test suite (`apps/api/test/invariants.e2e-spec.ts`) covering:
>    - Cross-tenant blocking: `Partner A` cannot read `Partner B`'s leads, bookings, ledger, or KYC files; `Builder A` cannot read/accept/reject `Builder B`'s leads or edit `Builder B`'s projects.
>    - Admin MFA bypass attempts return `401 MFA_REQUIRED`.
>    - Concurrent duplicate lead submissions, mid-flight mandate edits, tier lock permanence across cancellations, and direct SQL mutation rejections on all 5 immutable/append-only tables.
>    - Public project endpoints leak zero commercial fields.
> 2. Security & operational hardening:
>    - Helmet headers, strict CORS allowlist, rate limits on `/auth/*` and `/public/inquiries` and consent OTP, max upload size + MIME magic-byte check, path-traversal guard in `LocalDiskStorageAdapter`.
>    - Add `GET /api/v1/health` (DB ping + uptime) and graceful shutdown hooks.
>    - Add S3 `StorageAdapter` stub/implementation selectable via `STORAGE_DRIVER=s3` env var.
> 3. UI polish pass: check `375px` mobile layout across `(public)` and `(partner)`, verify loading/empty/error states (never blank screens), confirm `tabular-nums` on every ₹ value and ID, verify `no-fake-testimonials` rule, and add basic SEO metadata (`title`, `description`, `sitemap.xml`, `robots.txt`) on `(public)` routes.
> 4. Write a clear root `README.md` with exact setup steps, env vars, `docker compose up -d`, `schema.sql` apply command, `pnpm db:seed`, demo credentials, backup/restore drill (`pg_dump` / `pg_restore`), and test commands.
>
> **Verification required before finishing:**
> - Run the full unit + E2E + invariant test suite and report exact pass/fail counts.
> - Confirm clean production builds (`pnpm build`) for `apps/api`, `apps/web`, and `packages/shared`.
> - Output a brief security checklist highlighting anything requiring external credentials/legal review before live pilot (SMS/OTP DLT template, AWS S3 bucket policy, WhatsApp Business provider, RERA lawyer & CA sign-off on GST/TDS).
