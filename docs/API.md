# DealKarta REST API Contract (`API.md`)

- **Base URL:** `/api/v1`
- **Content-Type:** `application/json` (except multipart uploads & CSV exports)
- **OpenAPI Docs:** Served automatically at `/docs` by NestJS Swagger in non-production environments.
- **Money & Rates:** Every monetary field ends in `_paise` (serialized as **integer string**, e.g. `"1000000000"` = ₹1,00,00,000, avoiding JS safe-integer edge cases). Every percentage rate ends in `_bps` (integer, e.g. `350` = 3.50%, `750` = 7.50%).
- **Pagination:** Cursor or page-based: `?page=1&limit=20` (max `limit=100`).

---

## 1. Standard Response & Error Envelopes

**Paginated List Response:**
```json
{
  "data": [],
  "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

**Error Envelope:**
```json
{
  "error": {
    "code": "DUPLICATE_ACTIVE_LEAD",
    "message": "An active lead already exists for this buyer on the selected project.",
    "details": {},
    "requestId": "req_01J..."
  }
}
```

**Canonical Error Codes:**
| HTTP | Code | Meaning |
| :--- | :--- | :--- |
| 400 | `VALIDATION_ERROR` | Payload failed schema validation |
| 400 | `CONSENT_OTP_INVALID` | OTP missing, expired, wrong code, already consumed, or identity mismatch |
| 400 | `RERA_REQUIRED` | Cannot submit/approve non-exempt project without RERA number |
| 401 | `UNAUTHORIZED` | Missing/expired access token |
| 401 | `MFA_REQUIRED` | Admin account must complete TOTP verification |
| 403 | `EMAIL_VERIFICATION_REQUIRED` | Correct password supplied, but the account email is not verified yet |
| 403 | `FORBIDDEN_ROLE` | Role cannot invoke this endpoint |
| 403 | `CROSS_TENANT_FORBIDDEN` | Resource belongs to another partner or builder |
| 403 | `PARTNER_KYC_REQUIRED` | Partner must be `APPROVED` to view commissions or submit leads |
| 404 | `NOT_FOUND` | Resource missing (return 404 instead of leaking foreign IDs where appropriate) |
| 409 | `DUPLICATE_ACTIVE_LEAD` | Active lead already exists for `(project_id, buyer_phone_hash)` |
| 409 | `EMAIL_ALREADY_REGISTERED` | A partner account already exists for this email address |
| 409 | `INVALID_STATE_TRANSITION` | Requested status change is forbidden by state machine |
| 409 | `IMMUTABLE_RESOURCE` | Attempted edit/delete on snapshot, locked booking, or ledger row |
| 409 | `IDEMPOTENCY_CONFLICT` | Ledger write attempted with duplicate `idempotency_key` |
| 422 | `MANDATE_NOT_ACTIVE` | Selected commission route has no active mandate on this project |
| 429 | `RATE_LIMITED` | Too many OTP or login attempts |

---

## 2. RBAC & Tenant Isolation Matrix

Roles:
- `PUBLIC` — Unauthenticated visitor
- `PARTNER` — `INDIVIDUAL_FREELANCER`, `PROPERTY_CONSULTANT`, `DEALER_ADMIN`, `AGENCY_MEMBER` (commercial reads & lead submission require `kyc_status = APPROVED`)
- `BUILDER` — `BUILDER_USER` (scoped strictly to `builder_members.builder_id`)
- `OPS_ADMIN` — Platform operations & verification (requires `totp_enabled` + `mfa_verified`)
- `SUPER_ADMIN` — Full administrative & config control (requires `totp_enabled` + `mfa_verified`)

| Domain | PUBLIC | PARTNER | BUILDER | OPS_ADMIN | SUPER_ADMIN |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `/public/*` projects & inquiries | R / W(inq) | R | R | R | R |
| `/partner/projects` (with commercial mandates) | - | R (Approved KYC) | - | R | R |
| `/partner/leads` (own leads ONLY) | - | C, R (own) | - | R (all) | R (all) |
| `/builder/projects` (own builder ONLY) | - | - | C, U (own) | R, Approve | R, Approve |
| `/builder/leads` (own builder ONLY) | - | - | R, Accept/Reject/Milestone (own) | R (all) | R (all) |
| `/bookings` verify & tier lock | - | R (own) | C / milestone | Verify / Cancel | Verify / Cancel |
| `/bookings/:id/payment-proofs` (submit, review, download) | - | - | C / R / Download (own builder) | R / Review / Download | R / Review / Download |
| `/partner/ledger` (own entries ONLY) | - | R / CSV (own) | - | R (all) | R (all) |
| `/partner/leads/:id/consent/withdraw` (own lead ONLY, one-way) | - | U (once) | - | - | - |
| `/partner/data-rights-requests` (own requests ONLY) | - | C / R (own) | - | - | - |
| `/admin/data-rights-requests` (MFA required) | - | - | - | R / U | R / U |
| `/admin/ledger/entries` (append) | - | - | - | C (append) | C (append) |
| `/admin/ledger/export.csv` & `/admin/bookings/export.csv` (MFA required) | - | - | - | CSV | CSV |
| `/admin/tiers` config update | - | - | - | R | C / R |
| `/admin/audit-logs` | - | - | - | R | R |

**Mandatory Tenant Isolation Check:** Every query in `leads`, `bookings`, `ledger`, and `builder/projects` MUST scope `WHERE` by the authenticated user's `partner_user_id` or resolved `builder_id` membership — never trust `builder_id` or `partner_user_id` passed in the request body or URL alone.

---

## 3. Endpoints

### 3.1 Auth & MFA (`/auth`)
- `POST /auth/register/partner` - Register freelancer / consultant / dealer. Body: `{ fullName, phone, email, password, partnerKind, primaryCityId }`; `email` is required, trimmed, lowercased and must be unique (`409 EMAIL_ALREADY_REGISTERED` on duplicate; duplicate phone remains a validation error). Role is assigned server-side; admin roles can never self-register. Creates the account as `PENDING_VERIFICATION` with `email_verified_at = NULL`, sends a `SIGNUP` Email OTP (6 digits, 10 min TTL, max 5 attempts), and returns `{ userId, phoneE164, maskedEmail, otp: { challengeId, expiresAt, channel: "EMAIL" } }` (never the OTP code). Password login is blocked with `403 EMAIL_VERIFICATION_REQUIRED` until the email is verified.
- `POST /auth/otp/send` - Rate-limited (route throttle plus max 3/10 min per phone/email) and audited (`OTP_SENT` for phone, `EMAIL_OTP_SENT` with masked email for email). Accepts either the backward-compatible phone body `{ phone, purpose }` / `{ channel: "PHONE", phone, purpose }` or `{ channel: "EMAIL", email, purpose }`, where `purpose` is `"SIGNUP" | "LOGIN"` only (`"BUYER_CONSENT"` is rejected; phone buyer consent uses `/partner/leads/consent-otp`). Mixed phone+email payloads are rejected. Email sends return `{ challengeId, expiresAt, maskedEmail }`. For email `LOGIN`, the response is enumeration-safe and identical for unknown, suspended or deleted accounts (no challenge inserted and no email sent); active and `PENDING_VERIFICATION` accounts receive a code. Email OTPs reuse `PHONE_HASH_PEPPER` and are stored only as hashes.
- `POST /auth/otp/verify` - Verifies an OTP challenge atomically (`FOR UPDATE`, marks `verified_at`, never replays consumed codes). Accepts the same phone/email union as `/auth/otp/send` plus `code` (`{ channel: "EMAIL", email, purpose, code }`). Email verification sets `users.email_verified_at = COALESCE(email_verified_at, NOW())`; `SIGNUP` activates `PENDING_VERIFICATION -> ACTIVE` and issues a session, and `LOGIN` verification also activates a `PENDING_VERIFICATION` account (suspended/deleted accounts are never activated). Admin accounts (`OPS_ADMIN`/`SUPER_ADMIN`) never receive a session here: they get the same TOTP MFA challenge/enrollment-required response as password login. Non-admin verification returns `{ accessToken, user }` and sets the `HttpOnly; Secure; SameSite=Lax` refresh cookie; audited as `EMAIL_OTP_VERIFIED` with masked email only.
- `POST /auth/login` - Email/phone + password login. Password is verified first; if the password is correct but the account has an email with `email_verified_at IS NULL`, returns `403 EMAIL_VERIFICATION_REQUIRED` (details include `email` and `maskedEmail`) so the client can send a verification code. Suspended/inactive account checks and admin TOTP flow are unchanged: if admin and `totp_enabled = true`, returns `{ mfaRequired: true, tempMfaToken }`; otherwise issues access + refresh tokens.
- `POST /auth/mfa/enroll` - Authenticated admin generates TOTP secret + QR URI (`otplib`).
- `POST /auth/mfa/verify` - Verifies 6-digit TOTP code using `tempMfaToken` (or enrollment token), returns full admin `accessToken` containing `mfa_verified: true`.
- `POST /auth/refresh` - Rotates refresh token cookie and issues new access token.
- `POST /auth/logout` - Revokes current `refresh_sessions` row and clears cookie.
- `GET /auth/me` - Current user, role, KYC status (if partner), builder memberships (if builder), MFA state.

### 3.2 Public Catalog & Inquiries (`/public`) — SEO Safe, Commercials Stripped
- `GET /public/reference` — Active regions, cities, states (incl. RERA portal URLs), active property categories, active languages.
- `GET /public/projects` — Query: `region`, `city`, `category`, `possessionStatus`, `minPricePaise`, `maxPricePaise`, `search`, `featured`, `page`, `limit`.
  - **CRITICAL:** Returns public DTO **ONLY**: `id, slug, title, builderBrandName, city, state, category, locality, possessionStatus, expectedPossessionDate, priceMinPaise, priceMaxPaise, reraRegistrationNumber, reraShortCode, reraAuthorityName, reraPortalUrl, reraValidUntil, isReraExempt, isFeatured, primaryImageUrl, inventoryUpdatedAt`.
  - **STRICTLY EXCLUDED:** `commissionMandates`, `builderCommissionBps`, `basePlatformRetentionBps`, `qualifyingEvent`, `paymentTimelineDays`, internal builder contact info.
- `GET /public/projects/:slug` — Public project detail with `units[]`, approved public `media[]`, and Gujarat Order 108 QR URL when `requiresQrOnAds = true`. Same commercial exclusion applies.
- `POST /public/inquiries` - Rate-limited form submission for `Partner with Us (Builders)`, `Join as a Dealer`, `Become a Freelancer`, or general contact. Accepts additive `grievanceCategory` (`DATA_PRIVACY | CONSENT_WITHDRAWAL | COMMISSION | BOOKING | RERA_DISCLOSURE | OTHER`) only on `GENERAL` inquiries. When set, the response and admin inquiry APIs include `grievanceCategory`, a unique `grievanceTicketCode` (`PNX-G-YYYY-NNNNNN`) and `grievanceSlaDueAt` (7-day response target); non-grievance submissions keep returning the original fields with null grievance fields.

### 3.3 Files & Compliance Documents (`/files`)
- `POST /files/upload` — Multipart upload (max 10 MB; whitelist PDF/JPG/PNG/WEBP). Validates owner permissions & MIME magic bytes. Stores via `StorageAdapter` and returns `{ storageKey, mimeType, sizeBytes }`.
- `POST /documents` — Registers metadata row in `compliance_documents`.
- `GET /documents/:id/download` — Verifies caller owns the document (or belongs to owning builder/admin role), then streams file (local disk) or redirects to short-lived presigned S3 URL (`ttl=120s`). `Cache-Control: private, no-store`.

### 3.4 Partner Portal (`/partner`) — Requires `PARTNER` role
- `GET /partner/profile` / `PATCH /partner/profile` — Manage profile, experience, RERA agent number/state, masked payout bank details (encrypted at rest).
- `POST /partner/kyc/submit` — Moves `kyc_status` from `NOT_SUBMITTED` / `NEEDS_REUPLOAD` → `PENDING_REVIEW` once required KYC docs are attached.
- `GET /partner/dashboard` — KPI summary: active leads count, accepted/site-visit/negotiation counts, bookings, rolling 90-day verified bookings count, current tier (`STANDARD`/`GOLD`/`PLATINUM`), bookings needed for next tier, commission ledger totals (from `v_partner_commission_summary`).
- `GET /partner/projects` & `GET /partner/projects/:id` — **Requires `kyc_status = APPROVED`**. Returns project details PLUS active `commissionMandates[]` (`DIRECT` and/or `PLATFORM`) with projected partner net share given the partner's **current** tier!
- `POST /partner/leads/consent-otp` — Sends buyer consent OTP (`purpose = 'BUYER_CONSENT'`). Body: `{ projectId, buyerPhone, consentLanguage?: "en" | "hi" }`.
  - Pre-checks duplicate active lead (does not reveal *which* partner owns the buyer; returns generic `{ duplicateFound: true }` message if blocked).
  - Returns `{ challengeId, purposeTextSnapshot, consentVersion: "dpdp-v1.0", expiresAt }`.
- `POST /partner/leads` — **Atomic Lead Registration.** Body:
  ```json
  {
    "projectId": "uuid",
    "commissionRoute": "PLATFORM",
    "buyerFullName": "Amit Verma",
    "buyerPhone": "+919876543210",
    "buyerEmail": "amit@example.com",
    "buyerNotes": "Interested in 3 BHK high floor",
    "consentChallengeId": "uuid",
    "consentOtpCode": "123456"
  }
  ```
  - Executes inside **one PostgreSQL transaction**:
    1. Verify partner KYC is `APPROVED`.
    2. Fetch `LIVE` project + active `commission_mandate` for selected `route`.
    3. Verify `otp_challenges` row matches normalized phone + `BUYER_CONSENT` + valid code (consume atomically).
    4. Compute `buyer_phone_hash = HMAC-SHA256(pepper, e164)`.
    5. Check soft flag `is_same_builder_existing_lead`.
    6. Insert `leads` (rely on `uq_active_lead_per_project_buyer` unique constraint; catch PG `23505` → `409 DUPLICATE_ACTIVE_LEAD`).
    7. Insert immutable `buyer_consents`.
    8. Insert immutable `lead_commercial_terms` snapshot.
    9. Insert `lead_status_history` (`null -> SUBMITTED`).
    10. Insert `audit_logs` + queue builder notification.
- `GET /partner/leads` & `GET /partner/leads/:id` — Own leads only (includes `lead_commercial_terms` snapshot, timeline `history[]`, `protectionExpiresAt`, masked/full buyer contact per policy).
- `GET /partner/bookings` — Own bookings with locked tier & commission snapshot once verified.
- `GET /partner/ledger` — Summary (from `v_partner_commission_summary`) + paginated `commission_ledger_entries[]` (own rows only).
- `GET /partner/ledger/export.csv` - Streams downloadable CSV commission statement with booking code, entry type, bucket, amount (INR), tax/invoice/UTR references, and timestamp. Uses formula-safe RFC 4180 serialization, a safe `Content-Disposition` filename, `X-Content-Type-Options: nosniff`, export rate limiting, and writes an audit log with actor, filter and row count.
- `POST /partner/leads/:id/consent/withdraw` - Own lead only. Body `{ reason? }` (max 500 chars). Sets `buyer_consents.withdrawn_at` exactly once. Repeating the request is idempotent: returns the original `withdrawnAt` with `alreadyWithdrawn: true`, writes a replay audit log and never issues a second `UPDATE` or fires the one-way DB trigger. Ledger entries, commercial terms, status history and audit logs are never deleted.
- `POST /partner/data-rights-requests` / `GET /partner/data-rights-requests` - Create and list own data-rights requests. Body `{ requestType: "ERASURE" | "CORRECTION" | "CONSENT_WITHDRAWAL", leadId?, notes }`. Optional `leadId` must belong to the caller (foreign IDs return `403 CROSS_TENANT_FORBIDDEN`). New requests start `PENDING`; list supports `status`, `requestType`, `page`, `limit`.
- `POST /partner/disputes` / `GET /partner/disputes` - Raise/track dispute on own lead or rejected duplicate claim.
- `POST /partner/tickets` / `GET /partner/tickets` - General help/support tickets.

### 3.5 Builder Portal (`/builder`) — Scoped to `builder_members.builder_id`
- `GET /builder/profile` / `PATCH /builder/profile` — Company details, documents, verification status.
- `GET /builder/dashboard` — Pending SLA leads, expiring SLA alerts, total site visits, bookings awaiting verification, payable commission summary.
- `GET /builder/projects` / `POST /builder/projects` / `PATCH /builder/projects/:id` — Create/edit draft or update inventory/pricing/units. Submitting a project moves `DRAFT` → `PENDING_REVIEW` (admin approves to `LIVE`).
- `POST /builder/projects/:id/units` / `PATCH /builder/units/:unitId` — Update unit inventory counts and availability (`inventory_updated_at` auto-refreshed).
- `POST /builder/projects/:id/media` — Attach images, brochures, floor plans, or Gujarat RERA QR code.
- `GET /builder/projects/:id/mandates` — View mandate version history (read-only for builders once approved; builders can submit mandate change requests or admin creates new versions).
- `GET /builder/leads` & `GET /builder/leads/:id` — Leads strictly for this builder's projects. Includes `isSameBuilderExistingLead` warning badge and buyer consent proof summary (timestamp + verified channel — no OTP hash).
- `POST /builder/leads/:id/accept` — `SUBMITTED -> ACCEPTED`; sets `builder_responded_at` and `protection_expires_at = NOW() + lead_commercial_terms.lead_protection_days`.
- `POST /builder/leads/:id/reject` — `SUBMITTED -> REJECTED`; mandatory `{ reason }`. Releases unique duplicate slot.
- `POST /builder/leads/:id/milestone` — Move accepted lead forward (`ACCEPTED -> SITE_VISIT -> NEGOTIATION`). Logs `lead_status_history` + audit log.
- `POST /builder/bookings` — Record booking against an `ACCEPTED` / `SITE_VISIT` / `NEGOTIATION` lead. Body: `{ leadId, unitIdentifier, saleValuePaise, bookingAmountPaise?, bookingDate, evidenceStorageKey? }`. Moves lead → `BOOKED`, creates booking (`SUBMITTED`), appends `ESTIMATED` ledger entry (using lead's snapshot + provisional retention ceiling) pending admin verification.
- `GET /builder/bookings` — Bookings for this builder's projects.
- `POST /builder/bookings/:id/confirm-payable` — Audit-only payable confirmation (optional `paymentUtrReference`, `invoiceReference`, `evidenceStorageKey`, `note`). Writes an audit log and notifies the partner; it does not create a payment-proof row, mutate ledger rows or change booking status.
- `POST /builder/bookings/:id/payment-proofs` — **Multipart persisted payment proof** (`file` + `amountPaise`, `paymentDate`, `paymentMode`, `utrReference`, `invoiceReference`, `idempotencyKey`). Eligible only for `SUBMITTED` or `VERIFIED` bookings owned by the caller's builder, with at most one active `PENDING`/`APPROVED` proof per booking. Raw storage-key fields are rejected. Uses the private storage adapter with MIME/magic-byte/10 MB validation and returns a `PENDING` proof. Duplicate idempotency key or active normalized UTR returns `409 IDEMPOTENCY_CONFLICT`; ineligible state returns `409 INVALID_STATE_TRANSITION`.
- `GET /builder/bookings/:id/payment-proofs` — List persisted proofs for an owned booking (optional `status` filter). Rejected proofs remain visible and permit resubmission.
- `GET /builder/bookings/:id/payment-proofs/:proofId/download` — Authenticated private download for active members of the booking's builder; `Cache-Control: private, no-store`, no public URLs.


**Ledger Sign & Double-Counting Rule:**
- When a booking moves from `SUBMITTED` (`ESTIMATED`, `+X`) to `VERIFIED` (`APPROVED`, `+Y`), **always append** a reversing entry (`REVERSAL`, `-X`, `reverses_entry_id = estimatedEntry.id`) in the same transaction so `net_open_balance_paise` equals `Y` (never `X + Y`).
- `TAX_DEDUCTION` (TDS) and `SETTLEMENT_OUTFLOW` (`PAID_TO_PARTNER`) are recorded as **negative** `amount_paise` values. Example: `APPROVED +3,23,750` + `TDS -16,188` + `PAID_TO_PARTNER -3,07,562` → `net_open_balance_paise = 0`.

### 3.6 Admin Control Panel (`/admin`) — Requires `OPS_ADMIN`/`SUPER_ADMIN` + `mfa_verified`
- `GET /admin/dashboard` — Pending KYC, pending builders, pending projects, SLA-breached leads, open disputes, awaiting booking verifications, expiring docs (≤ 30 days).
- `GET /admin/partners` / `POST /admin/partners/:id/review` — `{ decision: "APPROVE" | "REJECT" | "NEEDS_REUPLOAD" | "SUSPEND", reason? }`.
- `GET /admin/builders` / `POST /admin/builders/:id/review` — Approve/reject/suspend builders.
- `GET /admin/projects` / `POST /admin/projects/:id/review` — Approve (`LIVE`), reject, pause, toggle `isFeatured` / `featuredUntil`.
- `POST /admin/projects/:id/mandates` — **Always creates a new `version_number`**; closes previous active mandate (`is_active = false, effective_to = NOW()`) inside one transaction. Never mutates old mandate rates or `lead_commercial_terms`.
- `GET /admin/tiers` / `POST /admin/tiers` (`SUPER_ADMIN` only) — Version tier retention config with effective dates.
- `GET /admin/leads` / `GET /admin/leads/:id` — Global search + duplicate/SLA oversight.
- `POST /admin/leads/:id/override-status` — Audited admin override (e.g., resolving a dispute, marking expired lead). Mandatory `reason`.
- `GET /admin/disputes` / `POST /admin/disputes/:id/resolve` — Resolve disputes (`RESOLVED_UPHELD`, `RESOLVED_OVERTURNED`, `CLOSED`).
- `GET /admin/bookings` — Filter by `SUBMITTED`, `VERIFIED`, `CANCELLED`.
- `POST /admin/bookings/:id/verify` — **Executes inside ONE serializable/row-locked transaction:**
  1. Lock booking row `FOR UPDATE`; confirm `status = 'SUBMITTED'`.
  2. Read immutable `lead_commercial_terms`.
  3. Query partner's strictly prior `VERIFIED` bookings in trailing 90 days (excluding current booking).
  4. Resolve tier (`STANDARD` / `GOLD` / `PLATINUM`) and `appliedRetentionBps` (respecting `route === 'DIRECT'` → `0` and `tier_discounts_allowed === false`).
  5. Compute exact BigInt paise math (`gross`, `platformShare`, `partnerGrossShare`).
  6. Update `bookings`: `status = 'VERIFIED'`, `verified_by_user_id`, `verified_at`, and all `locked_*` + `tier_locked_at` fields.
  7. Append reversing adjustment if prior `ESTIMATED` differed + append `APPROVED` ledger rows (`PARTNER_RECEIVABLE` and `PLATFORM_FEE` buckets) with deterministic `idempotency_key`.
  8. Write `audit_logs` + notify partner.
- `POST /admin/bookings/:id/cancel` — Cancels booking, appends reversing `CANCELLATION` / `REVERSAL` ledger entries (never deletes), records `cancellation_reason`, writes `audit_logs`.
- `GET /admin/bookings/:id/payment-proofs` — List persisted builder payment proofs for a booking (optional `status` filter).
- `POST /admin/bookings/:id/payment-proofs/:proofId/approve` — Row-locked review: requires a `PENDING` proof on a non-cancelled booking, appends exactly one `RECEIVED_FROM_BUILDER` ledger row using the proof UTR/invoice/evidence with deterministic `idempotency_key`, links it via `settlement_ledger_entry_id`, marks the proof `APPROVED`, and writes an audit log (actor, previous/new status, request ID). Existing ledger rows are never mutated and GST is never auto-posted.
- `POST /admin/bookings/:id/payment-proofs/:proofId/reject` — Requires `{ reason }`; marks a `PENDING` proof `REJECTED` with reviewer metadata and audit log. No ledger row is appended, and the builder may resubmit.
- `GET /admin/bookings/:id/payment-proofs/:proofId/download` — Authenticated private download (`Cache-Control: private, no-store`).
- `POST /admin/ledger/entries` — Append manual entry (`RECEIVED_FROM_BUILDER`, `TDS_DEDUCTION`, `GST_COMPONENT`, `PAID_TO_PARTNER`, `ADJUSTMENT`) with mandatory `reason`, `idempotencyKey`, and (for `PAID_TO_PARTNER`) `paymentUtrReference`, `invoiceReference` + `paymentEvidenceStorageKey` from a private file upload.
- `GET /admin/ledger` & `GET /admin/compliance/expiring` & `GET /admin/audit-logs` - Searchable compliance & immutable audit views.
- `GET /admin/ledger/export.csv` - MFA-protected (`OPS_ADMIN`/`SUPER_ADMIN`) quarterly ledger & GST summary CSV grouped by partner and agency. Optional `from` / `to` (`YYYY-MM-DD`, inclusive UTC dates); omitting both defaults to the current UTC calendar quarter, and a single supplied date completes the quarter range. Columns include entry counts, received-from-builder, TDS, GST component, paid-to-partner and net ledger movement in both INR and paise strings. Rate-limited, audited (actor, filter range, row count, request ID), formula-safe RFC 4180 CSV, safe attachment filename and `X-Content-Type-Options: nosniff`.
- `GET /admin/bookings/export.csv` - MFA-protected agency/partner booking transaction summary CSV. Same optional date-range/default-quarter behavior and security headers as the ledger export. Includes booking/lead codes, dates, status, project/builder/partner/agency identifiers, locked route/tier/bps, sale/booking/commission amounts in INR and paise, verification/cancellation metadata. Rate-limited and audited with actor, filter range, row count and request ID.
- `GET /admin/data-rights-requests` / `PATCH /admin/data-rights-requests/:id` - MFA-protected data-rights queue. List supports `status`, `requestType`, `search` (requester, email, lead code, notes), `page`, `limit`. Update body `{ status: "IN_REVIEW" | "COMPLETED" | "REJECTED", resolutionNotes? }`; `resolutionNotes` is required for `REJECTED`. Allowed transitions: `PENDING -> IN_REVIEW | REJECTED`; `IN_REVIEW -> COMPLETED | REJECTED`; terminal states are immutable. Tracks requester role, reviewer, timestamps, notes and resolution notes; rows are never hard-deleted and every review writes an audit log.
- `GET /admin/inquiries` / `PATCH /admin/inquiries/:id` - Manage public inquiry pipeline. List accepts additive `grievanceCategory` filter and returns grievance fields alongside the original inquiry shape.

**CSV export conventions (all CSV endpoints):**
- Cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with a single quote to neutralize spreadsheet formula injection.
- Values containing commas, double quotes, CR or LF use RFC 4180 double-quote escaping; rows use CRLF endings.
- Responses set `Content-Type: text/csv; charset=utf-8`, a sanitized attachment filename, and `X-Content-Type-Options: nosniff`.
- Every export is rate-limited (`RATE_LIMIT_EXPORT_LIMIT` per `RATE_LIMIT_EXPORT_TTL_SECONDS`) and writes an audit log containing the actor, filter/date range, exported row count and request ID.

---

## 4. State Transition Machines

**Projects:**
`DRAFT -> PENDING_REVIEW -> LIVE | REJECTED`
`REJECTED -> DRAFT -> PENDING_REVIEW`
`LIVE <-> PAUSED` | `LIVE / PAUSED -> ARCHIVED`

**Leads:**
`SUBMITTED -> ACCEPTED | REJECTED | EXPIRED | DISPUTED`
`ACCEPTED -> SITE_VISIT | NEGOTIATION | BOOKED | EXPIRED | CANCELLED | DISPUTED`
`SITE_VISIT -> NEGOTIATION | BOOKED | EXPIRED | CANCELLED | DISPUTED`
`NEGOTIATION -> BOOKED | EXPIRED | CANCELLED | DISPUTED`
`BOOKED -> CANCELLED` (only via booking cancellation flow)
`DISPUTED -> ACCEPTED | REJECTED | EXPIRED | CANCELLED` (admin resolution only)

**Bookings:**
`SUBMITTED -> VERIFIED | CANCELLED`
`VERIFIED -> CANCELLED` (reverses ledger entries; never deletes)

**Booking payment proofs:**
`(none) -> PENDING -> APPROVED | REJECTED`
`REJECTED -> PENDING` (new submission against the same eligible booking, new idempotency key)

**Data-rights requests:**
`PENDING -> IN_REVIEW | REJECTED`
`IN_REVIEW -> COMPLETED | REJECTED`
`COMPLETED` / `REJECTED` are terminal. Rejections require resolution notes.

**Buyer consent withdrawal:**
`(withdrawn_at NULL) -> withdrawn_at set` once, one-way. Repeated withdrawal requests return the original timestamp idempotently (`alreadyWithdrawn: true`) without mutating the row.
