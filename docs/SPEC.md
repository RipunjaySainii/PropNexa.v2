# PropNexa Web MVP — Build Specification (`SPEC.md`)

> Single source of truth for engineering agents (including Antigravity) building the **PropNexa** web marketplace. Mobile app (Flutter/Android) is explicitly out of scope for now; all business logic lives behind versioned `/api/v1/...` REST APIs so the future app plugs straight in without backend rewrites.

---

## 1. Locked Technology Stack (Verified Dec 2026)

| Layer | Locked Choice | Version / Line | Notes |
| :--- | :--- | :--- | :--- |
| **Runtime** | Node.js | `26 LTS` (Lithium) or `24 LTS` | Do NOT use Node 20 (EOL). |
| **Monorepo** | pnpm workspaces | Latest stable `pnpm` | Single repo: `apps/web`, `apps/api`, `packages/shared`. |
| **Frontend** | Next.js (App Router) | `16.x` (Active LTS) | TypeScript strict mode. Presentation layer only. |
| **Styling & UI** | Tailwind CSS + shadcn/ui | `tailwindcss@^4.3` + `tw-animate-css` | Do NOT install deprecated `tailwindcss-animate`. |
| **Backend API** | NestJS | `12.x` (`@nestjs/core`) | Modular monolith, REST + OpenAPI (`/docs`). |
| **Database** | PostgreSQL | `17+` (compatible with 16/17/18/19) | `schema.sql` is the canonical DDL source of truth. |
| **ORM** | **Drizzle ORM** + `drizzle-kit` | `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11` | **Pin stable `0.45.x`** — do NOT install `1.0.0-rc.*`! Use `node-postgres` (`pg`). |
| **Validation** | `zod` (shared schemas) + `nestjs-zod` or `class-validator` | Latest stable | Validate all incoming DTOs strictly; reject unknown keys. |
| **Auth** | JWT (short-lived access + rotating opaque refresh cookie) + `argon2` or `bcrypt` + `otplib` | Latest stable | TOTP MFA mandatory for `OPS_ADMIN` and `SUPER_ADMIN`. |
| **Local Dev Stubs** | Local disk uploads + console OTP/SMS adapter | Interface-driven (`StorageAdapter`, `OtpSender`) | Zero paid API keys required to run locally. |
| **Testing** | Vitest or Jest + Supertest + real Postgres test DB | Latest stable | Test invariants against real Postgres (never mock ledger SQL). |

### Why Drizzle ORM Was Selected (Instead of Prisma or TypeORM)
1. **Stability:** In Dec 2026, unpinned `npx prisma` pulls Prisma ORM 8 Release Candidate with breaking CLI changes, whereas `drizzle-orm@0.45.4` is production stable.
2. **PostgreSQL Fidelity:** PropNexa relies heavily on **partial unique indexes**, **CHECK constraints**, **composite foreign keys**, **`BIGINT` paise math**, and **immutability triggers** — Drizzle maps 1:1 to SQL without fighting an opaque abstraction layer or TypeORM migration drift.
3. **NestJS Integration:** Wire via a clean global `DRIZZLE_DB` provider using `drizzle-orm/node-postgres` (or `@nestjs/drizzle` ONLY if verified compatible with `0.45.4`; inspect `node_modules` before picking `defineRelations` vs `relations`).

---

## 2. Frozen Business Rules (No Guessing Allowed)

These decisions are **FINAL** for MVP. Do NOT invent alternate behavior.

### 2.1 Marketplace Principles
- Brand: **PropNexa** | Tagline: *Your Network. Your Clients. Your Commission.*
- Basic partner registration is **FREE**. No paywalls, subscriptions, or checkout billing in MVP.
- Launch categories: `Residential`, `Commercial`, `Plots / Land`, `Villas / Farmhouses`. (`Resale` and `Rental` exist in DB with `is_active = false`.)
- Launch regions: **Delhi NCR** (hub: Gurugram) and **Gujarat** (hub: Ahmedabad).
- Launch languages: English (`en`) and Hindi (`hi`) strings/preference ready (`gu` seeded as `is_active = false`).

### 2.2 Commission Routes (`DIRECT` vs `PLATFORM`)
Every project can have an active `DIRECT` mandate, an active `PLATFORM` mandate, or both. Partners pick the route **before** submitting a lead.
- **Model A (`DIRECT`):** Builder pays partner directly under written mandate. Platform retention is always `0 bps`. Ledger tracks milestones/estimates for visibility only; no platform payout occurs.
- **Model B (`PLATFORM`):** Builder pays PropNexa; PropNexa retains its tier-adjusted share and pays the partner after cleared receipt and verification.

### 2.3 Exact Monetary Arithmetic (Zero Floating Point)
- Currency stored in **integer `BIGINT` paise** (`1 INR = 100 paise`). Example: ₹1,00,00,000 = `1_000_000_000n` paise.
- Percentages stored in **integer basis points (`bps`)** (`1% = 100 bps`, `7.5% = 750 bps`).
- Formula (BigInt, round half-up):
  ```ts
  const mulBps = (amountPaise: bigint, bps: number): bigint =>
    (amountPaise * BigInt(bps) + 5000n) / 10000n;

  const grossCommissionPaise = mulBps(saleValuePaise, builderCommissionBps);
  const platformSharePaise = route === 'DIRECT'
    ? 0n
    : mulBps(grossCommissionPaise, appliedRetentionBps);
  const partnerGrossSharePaise = grossCommissionPaise - platformSharePaise;
  ```
- Invariant: `platformSharePaise + partnerGrossSharePaise === grossCommissionPaise` (enforced by DB `CHECK`).

### 2.4 Duplicate-Lead Scope, Consent, SLA & Protection Window
- **Duplicate scope = PER PROJECT** (`(project_id, buyer_phone_hash)` partial unique index).
  - Active blocking statuses: `SUBMITTED`, `ACCEPTED`, `SITE_VISIT`, `NEGOTIATION`, `BOOKED`, `DISPUTED`.
  - Released statuses (buyer may be re-submitted): `REJECTED`, `EXPIRED`, `CANCELLED`.
  - Same buyer phone on a *different* project of the same builder is **allowed**, with `is_same_builder_existing_lead = true` flagged to the builder/admin.
- **Phone normalization:** Strip spaces/dashes, ensure strict E.164 (`+91XXXXXXXXXX` default for 10-digit Indian numbers). Hash via `HMAC-SHA256(PHONE_HASH_PEPPER, e164)`.
- **Buyer consent (DPDP-aligned):** Lead submission requires a verified `otp_challenges` row (`purpose = 'BUYER_CONSENT'`) for that exact buyer phone number, recording itemized purpose text, consent version (`dpdp-v1.0`), channel, timestamp, and IP in `buyer_consents`. Checkbox-only consent is forbidden.
- **Builder accept/reject SLA:** Default `48 hours` (copied from mandate into `leads.sla_due_at`). Rejections require non-empty `builder_rejection_reason`.
- **Lead protection window:** Default `60 days` (copied from mandate) starting when the builder moves the lead to `ACCEPTED` (`protection_expires_at = builder_responded_at + lead_protection_days`).

### 2.5 Two-Layer Immutable Snapshotting & Partner Tier Lock Timing
1. **At Lead Submission (`lead_commercial_terms`):** Snapshot the project's active mandate version (`commission_route`, `builder_commission_bps`, `base_platform_retention_bps`, `tier_discounts_allowed`, `qualifying_event`, `payment_timeline_days`, `lead_protection_days`, `builder_sla_hours`). Editing/versioning the mandate later NEVER alters existing leads.
2. **At Booking Verification (`BOOKING_VERIFIED`):** Lock the **partner's tier and applied retention rate** immutably onto `bookings.locked_*`!
   - Why `BOOKING_VERIFIED` (not Submission, not Payout)?
     - Locking at *submission* penalizes growing partners on older pipeline leads.
     - Locking at *payout* lets slow builder cheques downgrade a partner's tier retroactively and sparks disputes.
   - **Exact Tier Query (strictly prior verified non-cancelled bookings in trailing 90 days):**
     Count rows in `bookings` where `partner_user_id = :partnerId`, `status = 'VERIFIED'`, and `verified_at >= :now - interval '90 days'` (excluding the current booking being verified).
     - `0–2` prior verified bookings → `STANDARD` (`1000 bps` / `10.00%` retention)
     - `3–9` prior verified bookings → `GOLD` (`750 bps` / `7.50%` retention)
     - `10+` prior verified bookings → `PLATINUM` (`500 bps` / `5.00%` retention)
   - If `lead_commercial_terms.tier_discounts_allowed = false` (or `commission_route = 'DIRECT'`), use `base_platform_retention_bps` directly (while still recording the computed tier for analytics).
   - **On Booking Cancellation:**
     - Transition booking to `CANCELLED`, lead to `CANCELLED` (or admin-specified state), record `cancellation_reason` and `cancelled_at`.
     - Append negative `CANCELLATION` / `REVERSAL` entries in `commission_ledger_entries` referencing `reverses_entry_id`. NEVER delete rows.
     - Cancelled bookings are automatically excluded from future rolling 90-day tier queries.
     - Previously verified **other** bookings are NEVER retroactively re-priced/clawed back if a later cancellation drops the partner below a tier threshold.

### 2.6 Commission Ledger (NOT a Stored-Value Wallet)
- Strictly append-only `commission_ledger_entries`. No `wallet_balance` column anywhere.
- Every write requires a unique `idempotency_key` so retries never double-credit or double-pay.
- Payouts in MVP are **manual compliant bank transfers** recorded by `OPS_ADMIN` / `SUPER_ADMIN` with `payment_utr_reference`, `invoice_reference`, and uploaded bank-transfer evidence (`PAID_TO_PARTNER` entry in `SETTLEMENT_OUTFLOW` bucket).

---

## 3. Repository Layout & Architecture Guardrails

```text
propnexa/
├── apps/
│   ├── api/                        # NestJS 12 modular monolith
│   │   ├── src/
│   │   │   ├── config/             # Env validation (zod)
│   │   │   ├── db/                 # Drizzle client, schema.ts mirror, seed.ts
│   │   │   ├── common/             # Guards (JWT, Roles, MFA), decorators, audit interceptor, phone/money utils
│   │   │   ├── adapters/           # StorageAdapter (LocalDisk / S3), OtpSender (Console / SMS)
│   │   │   └── modules/
│   │   │       ├── auth/
│   │   │       ├── users/
│   │   │       ├── reference/      # Regions, cities, categories, states, languages
│   │   │       ├── partners/       # KYC, profile, tier calculation
│   │   │       ├── builders/       # Builder onboarding & team
│   │   │       ├── projects/       # Inventory, media, public DTO projection
│   │   │       ├── mandates/       # Versioned commission mandates
│   │   │       ├── leads/          # Consent OTP, dedupe tx, snapshot, status transitions
│   │   │       ├── disputes/
│   │   │       ├── bookings/       # Submit, verify + tier lock, cancel
│   │   │       ├── ledger/         # Append-only entries, summary view, CSV export
│   │   │       ├── inquiries/      # Public lead-capture forms & support tickets
│   │   │       ├── notifications/
│   │   │       └── admin/          # Queues, approvals, compliance expiry, audit log viewer
│   │   └── test/                   # E2E invariant test suite (real Postgres)
│   └── web/                        # Next.js 16 App Router (ONE frontend app)
│       └── src/
│           ├── app/
│           │   ├── (public)/       # SSR/SEO: /, /projects, /projects/[slug], /how-it-works, /become-a-freelancer, /join-as-dealer, /partner-with-us, /about, /legal/*
│           │   ├── (auth)/         # /login, /register, /admin/mfa
│           │   ├── (partner)/      # /partner/dashboard, /partner/projects, /partner/leads, /partner/bookings, /partner/earnings, /partner/support, /partner/profile
│           │   ├── (builder)/      # /builder/dashboard, /builder/projects, /builder/leads, /builder/bookings, /builder/commissions, /builder/profile
│           │   └── (admin)/        # /admin/dashboard, /admin/partners, /admin/builders, /admin/projects, /admin/mandates, /admin/leads, /admin/disputes, /admin/ledger, /admin/audit, /admin/compliance
│           ├── components/         # Shared design system (shadcn/ui customized to PropNexa tokens)
│           └── lib/                # Typed API client, INR/paise formatters, auth helpers
├── packages/
│   └── shared/                     # Shared zod schemas, enums, error codes, BigInt money helpers
├── db/
│   └── schema.sql                  # Canonical PostgreSQL DDL
├── docs/
│   ├── SPEC.md
│   ├── API.md
│   └── PROMPTS.md
├── docker-compose.yml              # Local PostgreSQL 17 container
└── .env.example
```

### Hard Guardrails for Coding Agents
1. **Zero business logic in Next.js Server Actions.** All reads/writes enforcing auth, RBAC, dedupe, commission math, or ledger logic MUST call NestJS `/api/v1/...`.
2. **Server-side public DTO stripping:** Never rely on hiding fields in React. Public `/api/v1/public/projects*` endpoints MUST project only whitelisted fields (never `builder_commission_bps`, `base_platform_retention_bps`, `qualifying_event`, or mandate IDs).
3. **Private file storage only:** KYC documents, RERA certificates, booking evidence, and payout proofs live outside `public/` (local disk `./var/uploads/` in dev, S3 private bucket in prod) and download ONLY via authenticated, role-checked endpoints (or short-lived signed URLs).
4. **No `DELETE` or `UPDATE` on immutable tables** (`lead_commercial_terms`, `commission_ledger_entries`, `lead_status_history`, `audit_logs`).
5. **No AI-generated placeholder claims or fake testimonials** on public pages — show clean empty/pilot states until real verified data exists.
6. **Admin MFA gate:** `OPS_ADMIN` and `SUPER_ADMIN` cannot hit any `/api/v1/admin/*` endpoint without completing TOTP enrollment + verification (flagged via `mfa_verified: true` claim on access token).

---

## 4. Brand & Visual Design System

- **Primary color:** Navy Blue `#10243A` (trust, professionalism, stability — navbars, headings, primary brand chrome).
- **Accent color:** Emerald Green `#16A078` (growth, earnings, verified badges, primary CTAs).
- **Backgrounds:** White `#FFFFFF` and very light cool grey `#F5F7FA`; subtle borders `#E2E8F0`.
- **Semantic states:** Pending/Review Amber `#D97706`, Error/Rejected Red `#DC2626`, Info Slate `#475569`.
- **Typography:** Clean modern sans-serif (`Inter` or `Plus Jakarta Sans` via `next/font/google`) with `tabular-nums` on every currency amount, Lead ID, and bps percentage.
- **Tone & layout:** Crisp modern B2B proptech SaaS aesthetic (think Linear/Stripe-level whitespace & data tables) — **avoid** cluttered classifieds portal density, flashy popups, or stock collage banners.
- **Mobile web responsiveness:** Every partner dashboard view (`Explore Projects`, `Register Lead`, `My Leads`, `My Earnings`) must work cleanly at `375px` viewport width during the pilot while the native mobile app is deferred.
- **RERA ad-disclosure box (Gujarat Order 108 readiness):** On project detail pages, if `state.requires_qr_on_ads = true` (Gujarat), display a crisp top-right compliance card showing `rera_short_code`, `rera_qr_storage_key` image (when uploaded), and `rera_portal_url`.

---

## 5. State-Wise RERA & KYC Checklist (No Single Hardcoded Regex!)

Formats differ even within one state and year (e.g., Haryana `RC/REP/HARERA/GGM/...` vs `HRERA-PKL-...` vs older `288 of 2017`; Delhi `DLRERA2026P0007`; UP `UPRERAAGT...`; Gujarat `PR/GJ/...` or short code `RAA16989` with Order 108 QR code).

- Store registration numbers as trimmed `VARCHAR(160)` (`>= 5` chars) — **do NOT apply a single strict regex**.
- Always pair with `rera_state_code` (`HR`, `DL`, `UP`, `GJ`), `rera_authority_name`, `rera_portal_url` (from `states` table), `rera_valid_until`, and uploaded certificate in `compliance_documents`.
- Surface expiring documents (`expires_on <= NOW() + 30 days`) in `/admin/compliance`.

---

## 6. Seed Data Plan (`apps/api/src/db/seed.ts`)

Provide an idempotent seed script (`pnpm db:seed`) creating realistic non-production dummy accounts (print credentials clearly in README/terminal; mark all as `SEEDED` demo data):
1. `SUPER_ADMIN` (with pre-printed dev TOTP secret) + `OPS_ADMIN`.
2. **2 Approved Builders:** One NCR builder (Gurugram/Noida), one Gujarat builder (Ahmedabad/Surat).
3. **4 Live Projects across all 4 launch categories** (Residential in Gurugram, Commercial SCO in Noida, Plotted Development in Dholera, Villa/Farmhouse community in Ahmedabad with dummy `rera_short_code`) + **1 `PENDING_REVIEW` draft** to test admin approval.
4. Active `DIRECT` + `PLATFORM` mandates on live projects (mirroring blueprint example: `2.50%` Direct vs `3.50%` Platform on a ₹1 Cr project).
5. **3 Approved Partners:**
   - Partner A (`STANDARD`, 0 verified bookings)
   - Partner B (`GOLD`, 3 verified bookings in trailing 90 days — tests 7.5% lock!)
   - Partner C (`INDIVIDUAL_FREELANCER`, `KYC PENDING_REVIEW` — tests admin approval queue)
6. **Sample Leads & Bookings** showing: `SUBMITTED`, `ACCEPTED`, `REJECTED` (with reason), `BOOKED` (`VERIFIED` + `ESTIMATED`/`APPROVED`/`PAID_TO_PARTNER` ledger entries), and 1 `OPEN` duplicate dispute.

---

## 7. Local Environment Variables (`.env.example`)

```env
NODE_ENV=development
DATABASE_URL=postgresql://propnexa:propnexa_dev@localhost:5432/propnexa
PORT=4000
CORS_ORIGIN=http://localhost:3000

JWT_ACCESS_SECRET=change-me-access-32-chars-minimum
JWT_REFRESH_SECRET=change-me-refresh-32-chars-minimum
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL_DAYS=30

PHONE_HASH_PEPPER=change-me-hmac-pepper-secret
FIELD_ENCRYPTION_KEY=change-me-32-byte-base64-aes-key

STORAGE_DRIVER=local
LOCAL_UPLOAD_DIR=./var/uploads

OTP_DRIVER=console
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
```
