-- =============================================================================
-- PropNexa — Real Estate Freelancer Marketplace
-- Database Schema (PostgreSQL 16+ / 17 / 18 / 19 compatible)
-- Source of Truth for Drizzle ORM (0.45.x) + NestJS 12
-- =============================================================================
-- Design Principles:
--   1. All monetary values stored as BIGINT paise (1 INR = 100 paise). No FLOAT.
--   2. All rates stored as INTEGER basis points (1% = 100 bps; 7.5% = 750 bps).
--   3. NO mutable wallet_balance column anywhere. Balances derive strictly from
--      summing append-only commission_ledger_entries rows.
--   4. Immutable snapshots enforced by PostgreSQL triggers on:
--      - lead_commercial_terms (mandate terms locked at lead submission)
--      - bookings.locked_*     (partner tier & retention locked at verification)
--      - commission_ledger_entries (append-only financial ledger)
--      - lead_status_history   (append-only status audit trail)
--      - audit_logs            (append-only system audit log)
--   5. Atomic duplicate prevention: per-project partial unique index on
--      (project_id, buyer_phone_hash) for active lead statuses.
--   6. No binary blobs stored in Postgres; only S3 / local-disk storage keys.
--   7. Extensible taxonomy tables (regions, cities, property_categories, languages)
--      so Resale/Rental, new states, and Gujarati launch require zero migrations.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- =============================================================================
-- ENUMS
-- =============================================================================

CREATE TYPE user_role AS ENUM (
  'INDIVIDUAL_FREELANCER',
  'PROPERTY_CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER',
  'BUILDER_USER',
  'OPS_ADMIN',
  'SUPER_ADMIN'
);

CREATE TYPE user_status AS ENUM (
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'DELETED'
);

CREATE TYPE otp_purpose AS ENUM (
  'SIGNUP',
  'LOGIN',
  'BUYER_CONSENT',
  'ADMIN_MFA_RESET'
);

CREATE TYPE document_owner_type AS ENUM (
  'USER',
  'AGENCY',
  'BUILDER',
  'PROJECT',
  'BOOKING',
  'DISPUTE'
);

CREATE TYPE verification_status AS ENUM (
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'NEEDS_REUPLOAD',
  'EXPIRED',
  'SUSPENDED'
);

CREATE TYPE partner_kind AS ENUM (
  'FREELANCER',
  'CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER'
);

CREATE TYPE agency_member_role AS ENUM (
  'OWNER',
  'MANAGER',
  'ASSOCIATE'
);

CREATE TYPE builder_member_role AS ENUM (
  'OWNER',
  'SALES_MANAGER',
  'FINANCE',
  'VIEWER'
);

CREATE TYPE project_approval_status AS ENUM (
  'DRAFT',
  'PENDING_REVIEW',
  'LIVE',
  'PAUSED',
  'REJECTED',
  'ARCHIVED'
);

CREATE TYPE possession_status AS ENUM (
  'NEW_LAUNCH',
  'UNDER_CONSTRUCTION',
  'READY_TO_MOVE'
);

CREATE TYPE availability_status AS ENUM (
  'AVAILABLE',
  'LIMITED',
  'SOLD_OUT'
);

CREATE TYPE project_media_type AS ENUM (
  'IMAGE',
  'BROCHURE',
  'FLOOR_PLAN',
  'VIDEO'
);

CREATE TYPE commission_route AS ENUM (
  'DIRECT',
  'PLATFORM'
);

CREATE TYPE partner_tier_code AS ENUM (
  'STANDARD',
  'GOLD',
  'PLATINUM'
);

CREATE TYPE lead_status AS ENUM (
  'SUBMITTED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'SITE_VISIT',
  'NEGOTIATION',
  'BOOKED',
  'CANCELLED',
  'DISPUTED'
);

CREATE TYPE consent_channel AS ENUM (
  'OTP_SMS',
  'OTP_WHATSAPP',
  'WEB_CONSENT_LINK'
);

CREATE TYPE dispute_category AS ENUM (
  'DUPLICATE_OWNERSHIP',
  'REJECTION_APPEAL',
  'PROTECTION_EXPIRY',
  'COMMISSION_DISPUTE',
  'OTHER'
);

CREATE TYPE dispute_status AS ENUM (
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_UPHELD',
  'RESOLVED_OVERTURNED',
  'CLOSED'
);

CREATE TYPE booking_status AS ENUM (
  'SUBMITTED',
  'VERIFIED',
  'CANCELLED'
);

CREATE TYPE booking_payment_proof_status AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED'
);

CREATE TYPE ledger_entry_type AS ENUM (
  'ESTIMATED',
  'UNDER_VERIFICATION',
  'APPROVED',
  'RECEIVED_FROM_BUILDER',
  'PAID_TO_PARTNER',
  'TDS_DEDUCTION',
  'GST_COMPONENT',
  'ADJUSTMENT',
  'CANCELLATION',
  'REVERSAL'
);

CREATE TYPE ledger_bucket AS ENUM (
  'PARTNER_RECEIVABLE',
  'PLATFORM_FEE',
  'TAX_DEDUCTION',
  'SETTLEMENT_OUTFLOW'
);

CREATE TYPE inquiry_type AS ENUM (
  'BUILDER',
  'DEALER',
  'FREELANCER',
  'GENERAL'
);

CREATE TYPE inquiry_status AS ENUM (
  'NEW',
  'CONTACTED',
  'CONVERTED',
  'CLOSED'
);

CREATE TYPE grievance_category AS ENUM (
  'DATA_PRIVACY',
  'CONSENT_WITHDRAWAL',
  'COMMISSION',
  'BOOKING',
  'RERA_DISCLOSURE',
  'OTHER'
);

CREATE TYPE data_rights_request_type AS ENUM (
  'ERASURE',
  'CORRECTION',
  'CONSENT_WITHDRAWAL'
);

CREATE TYPE data_rights_request_status AS ENUM (
  'PENDING',
  'IN_REVIEW',
  'COMPLETED',
  'REJECTED'
);

CREATE TYPE ticket_status AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED'
);

CREATE TYPE notification_channel AS ENUM (
  'IN_APP',
  'EMAIL',
  'SMS',
  'WHATSAPP'
);

CREATE TYPE notification_status AS ENUM (
  'QUEUED',
  'SENT',
  'FAILED',
  'READ'
);

-- =============================================================================
-- HELPER TRIGGER FUNCTIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fn_reject_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable/append-only. % operations are forbidden.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

-- =============================================================================
-- 1. EXTENSIBLE TAXONOMY & GEOGRAPHY
-- =============================================================================

CREATE TABLE languages (
  code          VARCHAR(10) PRIMARY KEY,
  name          VARCHAR(60) NOT NULL,
  is_active     BOOLEAN NOT NULL DEFAULT false,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE states (
  code                CHAR(2) PRIMARY KEY,
  name                VARCHAR(80) NOT NULL UNIQUE,
  rera_authority_name VARCHAR(160) NOT NULL,
  rera_portal_url     TEXT NOT NULL,
  requires_qr_on_ads  BOOLEAN NOT NULL DEFAULT false,
  is_active           BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE regions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          VARCHAR(60) NOT NULL UNIQUE,
  name          VARCHAR(100) NOT NULL,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE cities (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id     UUID NOT NULL REFERENCES regions(id),
  state_code    CHAR(2) NOT NULL REFERENCES states(code),
  slug          VARCHAR(80) NOT NULL UNIQUE,
  name          VARCHAR(100) NOT NULL,
  is_hub        BOOLEAN NOT NULL DEFAULT false,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_cities_region ON cities(region_id);
CREATE INDEX idx_cities_state ON cities(state_code);

CREATE TABLE property_categories (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          VARCHAR(60) NOT NULL UNIQUE,
  name          VARCHAR(100) NOT NULL,
  description   TEXT,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0
);

-- =============================================================================
-- 2. IDENTITY, AUTH, MFA & COMPLIANCE DOCUMENTS
-- =============================================================================

CREATE TABLE users (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 CITEXT UNIQUE,
  phone_e164            VARCHAR(16) NOT NULL UNIQUE,
  full_name             VARCHAR(160) NOT NULL,
  password_hash         TEXT,
  role                  user_role NOT NULL,
  status                user_status NOT NULL DEFAULT 'PENDING_VERIFICATION',
  totp_secret_encrypted TEXT,
  totp_enabled          BOOLEAN NOT NULL DEFAULT false,
  preferred_language    VARCHAR(10) NOT NULL DEFAULT 'en' REFERENCES languages(code),
  last_login_at         TIMESTAMPTZ,
  email_verified_at     TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_phone_e164 CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
  -- Note: mandatory TOTP MFA for OPS_ADMIN / SUPER_ADMIN is enforced at login & admin
  -- API guard layer (mfa_verified claim) so initial bootstrap enrollment can complete.
);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE refresh_sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash         CHAR(64) NOT NULL UNIQUE,
  user_agent         TEXT,
  ip_address         INET,
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_sessions_user ON refresh_sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE otp_challenges (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose          otp_purpose NOT NULL,
  channel          VARCHAR(10) NOT NULL DEFAULT 'PHONE',
  phone_e164       VARCHAR(16),
  email            CITEXT,
  code_hash        CHAR(64) NOT NULL,
  context_ref_type VARCHAR(40),
  context_ref_id   UUID,
  attempts_count   INTEGER NOT NULL DEFAULT 0,
  max_attempts     INTEGER NOT NULL DEFAULT 5,
  expires_at       TIMESTAMPTZ NOT NULL,
  verified_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_otp_channel CHECK (channel IN ('PHONE', 'EMAIL')),
  CONSTRAINT chk_otp_channel_identity CHECK (
    (
      channel = 'PHONE'
      AND phone_e164 IS NOT NULL
      AND phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
      AND email IS NULL
    )
    OR (
      channel = 'EMAIL'
      AND email IS NOT NULL
      AND phone_e164 IS NULL
    )
  ),
  CONSTRAINT chk_otp_buyer_consent_channel CHECK (
    purpose <> 'BUYER_CONSENT' OR channel = 'PHONE'
  ),
  CONSTRAINT chk_otp_attempts CHECK (attempts_count >= 0 AND attempts_count <= max_attempts)
);

CREATE INDEX idx_otp_lookup ON otp_challenges(phone_e164, purpose, expires_at DESC) WHERE verified_at IS NULL;
CREATE INDEX idx_otp_challenges_email_lookup ON otp_challenges(email, purpose, created_at DESC) WHERE channel = 'EMAIL';

CREATE TABLE compliance_documents (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type            document_owner_type NOT NULL,
  owner_id              UUID NOT NULL,
  doc_type              VARCHAR(60) NOT NULL,
  state_code            CHAR(2) REFERENCES states(code),
  doc_number            VARCHAR(140),
  storage_key           TEXT NOT NULL,
  original_filename     VARCHAR(255) NOT NULL,
  mime_type             VARCHAR(100) NOT NULL,
  size_bytes            BIGINT NOT NULL CHECK (size_bytes > 0),
  expires_on            DATE,
  verification_status   verification_status NOT NULL DEFAULT 'PENDING_REVIEW',
  uploaded_by_user_id   UUID NOT NULL REFERENCES users(id),
  verified_by_user_id   UUID REFERENCES users(id),
  verified_at           TIMESTAMPTZ,
  rejection_reason      TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_docs_owner ON compliance_documents(owner_type, owner_id);
CREATE INDEX idx_docs_expiry ON compliance_documents(expires_on) WHERE expires_on IS NOT NULL AND verification_status = 'APPROVED';

CREATE TRIGGER trg_compliance_docs_updated_at
  BEFORE UPDATE ON compliance_documents FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- =============================================================================
-- 3. PARTNER PROFILES, AGENCIES (V2-READY) & BUILDERS
-- =============================================================================

CREATE TABLE partner_profiles (
  user_id                       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  partner_kind                  partner_kind NOT NULL,
  years_experience              SMALLINT CHECK (years_experience IS NULL OR years_experience >= 0),
  primary_city_id               UUID REFERENCES cities(id),
  rera_agent_number             VARCHAR(140),
  rera_state_code               CHAR(2) REFERENCES states(code),
  rera_valid_until              DATE,
  pan_last4                     CHAR(4),
  pan_hash                      CHAR(64),
  kyc_status                    verification_status NOT NULL DEFAULT 'NOT_SUBMITTED',
  kyc_reviewed_by_user_id       UUID REFERENCES users(id),
  kyc_reviewed_at               TIMESTAMPTZ,
  kyc_rejection_reason          TEXT,
  payout_account_holder         VARCHAR(160),
  payout_account_last4          CHAR(4),
  payout_ifsc                   VARCHAR(11),
  payout_bank_details_encrypted TEXT,
  -- Display cache ONLY. Authoritative tier is ALWAYS calculated from bookings table.
  current_tier_cache            partner_tier_code NOT NULL DEFAULT 'STANDARD',
  tier_cache_updated_at         TIMESTAMPTZ,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_partner_kyc_status ON partner_profiles(kyc_status);

CREATE TRIGGER trg_partner_profiles_updated_at
  BEFORE UPDATE ON partner_profiles FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE agencies (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name          VARCHAR(200) NOT NULL,
  display_name        VARCHAR(160) NOT NULL,
  owner_user_id       UUID NOT NULL REFERENCES users(id),
  gstin               VARCHAR(15),
  pan_last4           CHAR(4),
  pan_hash            CHAR(64),
  rera_agent_number   VARCHAR(140),
  rera_state_code     CHAR(2) REFERENCES states(code),
  rera_valid_until    DATE,
  verification_status verification_status NOT NULL DEFAULT 'PENDING_REVIEW',
  verified_by_user_id UUID REFERENCES users(id),
  verified_at         TIMESTAMPTZ,
  rejection_reason    TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_agencies_updated_at
  BEFORE UPDATE ON agencies FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE agency_memberships (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id          UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role        agency_member_role NOT NULL DEFAULT 'ASSOCIATE',
  internal_split_bps INTEGER NOT NULL DEFAULT 0 CHECK (internal_split_bps BETWEEN 0 AND 10000),
  is_active          BOOLEAN NOT NULL DEFAULT true,
  joined_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agency_id, user_id)
);

CREATE INDEX idx_agency_members_user ON agency_memberships(user_id) WHERE is_active = true;

CREATE TABLE builders (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name                 VARCHAR(220) NOT NULL,
  brand_name                 VARCHAR(160) NOT NULL,
  cin_or_llpin               VARCHAR(32),
  gstin                      VARCHAR(15),
  pan_last4                  CHAR(4),
  pan_hash                   CHAR(64),
  authorized_signatory_name  VARCHAR(160) NOT NULL,
  authorized_signatory_email CITEXT NOT NULL,
  registered_address         TEXT NOT NULL,
  hq_city_id                 UUID REFERENCES cities(id),
  verification_status        verification_status NOT NULL DEFAULT 'PENDING_REVIEW',
  agreement_doc_id           UUID REFERENCES compliance_documents(id),
  agreement_signed_at        TIMESTAMPTZ,
  verified_by_user_id        UUID REFERENCES users(id),
  verified_at                TIMESTAMPTZ,
  rejection_reason           TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_builders_status ON builders(verification_status);

CREATE TRIGGER trg_builders_updated_at
  BEFORE UPDATE ON builders FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE builder_members (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  builder_id  UUID NOT NULL REFERENCES builders(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role builder_member_role NOT NULL DEFAULT 'SALES_MANAGER',
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (builder_id, user_id)
);

CREATE INDEX idx_builder_members_user ON builder_members(user_id) WHERE is_active = true;

-- =============================================================================
-- 4. PROJECTS, INVENTORY & VERSIONED COMMISSION MANDATES
-- =============================================================================

CREATE TABLE projects (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                      VARCHAR(180) NOT NULL UNIQUE,
  builder_id                UUID NOT NULL REFERENCES builders(id),
  city_id                   UUID NOT NULL REFERENCES cities(id),
  category_id               UUID NOT NULL REFERENCES property_categories(id),
  title                     VARCHAR(220) NOT NULL,
  locality                  VARCHAR(180) NOT NULL,
  description               TEXT NOT NULL,
  approval_status           project_approval_status NOT NULL DEFAULT 'DRAFT',
  is_featured               BOOLEAN NOT NULL DEFAULT false,
  featured_until            TIMESTAMPTZ,
  possession_status         possession_status NOT NULL,
  expected_possession_date  DATE,
  price_min_paise           BIGINT NOT NULL CHECK (price_min_paise >= 0),
  price_max_paise           BIGINT NOT NULL,
  price_currency            CHAR(3) NOT NULL DEFAULT 'INR',
  -- State-flexible RERA fields (supports HRERA, Delhi RERA, UP RERA, GujRERA incl. Order 108 QR)
  is_rera_exempt            BOOLEAN NOT NULL DEFAULT false,
  rera_exemption_reason     TEXT,
  rera_registration_number  VARCHAR(160),
  rera_short_code           VARCHAR(80),
  rera_authority_name       VARCHAR(160),
  rera_portal_url           TEXT,
  rera_qr_storage_key       TEXT,
  rera_valid_until          DATE,
  primary_image_storage_key TEXT,
  inventory_updated_at      TIMESTAMPTZ,
  submitted_at              TIMESTAMPTZ,
  approved_by_user_id       UUID REFERENCES users(id),
  approved_at               TIMESTAMPTZ,
  rejection_reason          TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_project_price_range CHECK (price_max_paise >= price_min_paise),
  CONSTRAINT chk_project_rera_gate CHECK (
    approval_status IN ('DRAFT', 'REJECTED', 'ARCHIVED')
    OR (is_rera_exempt = true AND rera_exemption_reason IS NOT NULL AND length(trim(rera_exemption_reason)) > 0)
    OR (is_rera_exempt = false AND rera_registration_number IS NOT NULL AND length(trim(rera_registration_number)) > 0)
  ),
  -- Supports composite FK from leads so lead.builder_id ALWAYS equals project.builder_id
  UNIQUE (id, builder_id)
);

CREATE INDEX idx_projects_public_filter ON projects(approval_status, city_id, category_id, price_min_paise, price_max_paise)
  WHERE approval_status = 'LIVE';
CREATE INDEX idx_projects_builder ON projects(builder_id);
CREATE INDEX idx_projects_featured ON projects(is_featured, featured_until) WHERE approval_status = 'LIVE' AND is_featured = true;

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE project_units (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  unit_label          VARCHAR(100) NOT NULL,
  carpet_area_sqft    NUMERIC(10, 2) CHECK (carpet_area_sqft IS NULL OR carpet_area_sqft > 0),
  super_area_sqft     NUMERIC(10, 2) CHECK (super_area_sqft IS NULL OR super_area_sqft > 0),
  base_price_paise    BIGINT NOT NULL CHECK (base_price_paise >= 0),
  total_units         INTEGER NOT NULL DEFAULT 0 CHECK (total_units >= 0),
  available_units     INTEGER NOT NULL DEFAULT 0 CHECK (available_units >= 0),
  availability_status availability_status NOT NULL DEFAULT 'AVAILABLE',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_units_available CHECK (available_units <= total_units)
);

CREATE INDEX idx_project_units_project ON project_units(project_id);

CREATE TRIGGER trg_project_units_updated_at
  BEFORE UPDATE ON project_units FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE project_media (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  media_type  project_media_type NOT NULL,
  title       VARCHAR(160),
  storage_key TEXT NOT NULL,
  is_public   BOOLEAN NOT NULL DEFAULT false,
  is_approved BOOLEAN NOT NULL DEFAULT false,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_project_media_project ON project_media(project_id, sort_order);

CREATE TABLE partner_saved_projects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_partner_saved_project UNIQUE (partner_user_id, project_id)
);

CREATE INDEX idx_partner_saved_projects_user ON partner_saved_projects(partner_user_id, created_at DESC);

CREATE TABLE partner_tiers_config (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tier_code                 partner_tier_code NOT NULL,
  min_verified_bookings_90d INTEGER NOT NULL CHECK (min_verified_bookings_90d >= 0),
  platform_retention_bps    INTEGER NOT NULL CHECK (platform_retention_bps BETWEEN 0 AND 10000),
  rolling_window_days       INTEGER NOT NULL DEFAULT 90 CHECK (rolling_window_days > 0),
  is_active                 BOOLEAN NOT NULL DEFAULT true,
  effective_from            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to              TIMESTAMPTZ,
  updated_by_user_id        UUID REFERENCES users(id),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_active_tier_config
  ON partner_tiers_config(tier_code)
  WHERE is_active = true AND effective_to IS NULL;

CREATE TABLE commission_mandates (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id                  UUID NOT NULL REFERENCES projects(id),
  route                       commission_route NOT NULL,
  version_number              INTEGER NOT NULL CHECK (version_number >= 1),
  is_active                   BOOLEAN NOT NULL DEFAULT true,
  builder_commission_bps      INTEGER NOT NULL CHECK (builder_commission_bps > 0 AND builder_commission_bps <= 2500),
  base_platform_retention_bps INTEGER NOT NULL CHECK (base_platform_retention_bps BETWEEN 0 AND 10000),
  tier_discounts_allowed      BOOLEAN NOT NULL DEFAULT true,
  qualifying_event            TEXT NOT NULL,
  payment_timeline_days       INTEGER NOT NULL CHECK (payment_timeline_days > 0),
  deductions_note             TEXT,
  lead_protection_days        INTEGER NOT NULL DEFAULT 60 CHECK (lead_protection_days > 0),
  builder_sla_hours           INTEGER NOT NULL DEFAULT 48 CHECK (builder_sla_hours > 0),
  mandate_doc_id              UUID REFERENCES compliance_documents(id),
  effective_from              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to                TIMESTAMPTZ,
  created_by_user_id          UUID NOT NULL REFERENCES users(id),
  approved_by_user_id         UUID REFERENCES users(id),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, route, version_number),
  CONSTRAINT chk_direct_zero_retention CHECK (
    (route = 'DIRECT' AND base_platform_retention_bps = 0 AND tier_discounts_allowed = false)
    OR route = 'PLATFORM'
  )
);

CREATE UNIQUE INDEX uq_active_mandate_per_project_route
  ON commission_mandates(project_id, route)
  WHERE is_active = true AND effective_to IS NULL;

-- Prevent silent editing of commercial terms on existing mandate versions.
-- Only closing (is_active -> false, effective_to set) or approving is allowed.
CREATE OR REPLACE FUNCTION fn_protect_commission_mandate()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (
    NEW.project_id <> OLD.project_id OR
    NEW.route <> OLD.route OR
    NEW.version_number <> OLD.version_number OR
    NEW.builder_commission_bps <> OLD.builder_commission_bps OR
    NEW.base_platform_retention_bps <> OLD.base_platform_retention_bps OR
    NEW.tier_discounts_allowed <> OLD.tier_discounts_allowed OR
    NEW.qualifying_event <> OLD.qualifying_event OR
    NEW.payment_timeline_days <> OLD.payment_timeline_days OR
    COALESCE(NEW.deductions_note, '') <> COALESCE(OLD.deductions_note, '') OR
    NEW.lead_protection_days <> OLD.lead_protection_days OR
    NEW.builder_sla_hours <> OLD.builder_sla_hours
  ) THEN
    RAISE EXCEPTION 'Commission mandate terms are immutable. Create a new version_number row instead.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_commission_mandate
  BEFORE UPDATE ON commission_mandates FOR EACH ROW EXECUTE FUNCTION fn_protect_commission_mandate();

CREATE TRIGGER trg_no_delete_commission_mandate
  BEFORE DELETE ON commission_mandates FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

-- =============================================================================
-- 5. LEADS, BUYER CONSENT, IMMUTABLE SNAPSHOTS & DISPUTES
-- =============================================================================

CREATE SEQUENCE seq_lead_code START 1001;
CREATE SEQUENCE seq_booking_code START 1001;
CREATE SEQUENCE seq_dispute_code START 1001;
CREATE SEQUENCE seq_ticket_code START 1001;
CREATE SEQUENCE seq_grievance_code START 1001;

CREATE TABLE leads (
  id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_code                     VARCHAR(32) NOT NULL UNIQUE DEFAULT (
    'PNX-L-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_lead_code')::TEXT, 6, '0')
  ),
  project_id                    UUID NOT NULL,
  builder_id                    UUID NOT NULL,
  partner_user_id               UUID NOT NULL REFERENCES users(id),
  agency_id                     UUID REFERENCES agencies(id),
  commission_route              commission_route NOT NULL,
  buyer_full_name               VARCHAR(160) NOT NULL,
  buyer_phone_e164              VARCHAR(16) NOT NULL,
  -- HMAC-SHA256(pepper, normalized_e164_phone) stored in lowercase hex
  buyer_phone_hash              CHAR(64) NOT NULL,
  buyer_email                   CITEXT,
  buyer_notes                   TEXT,
  -- Soft warning flag if same buyer already has an active lead on another project of this builder
  is_same_builder_existing_lead BOOLEAN NOT NULL DEFAULT false,
  status                        lead_status NOT NULL DEFAULT 'SUBMITTED',
  submitted_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sla_due_at                    TIMESTAMPTZ NOT NULL,
  builder_responded_at          TIMESTAMPTZ,
  builder_rejection_reason      TEXT,
  protection_expires_at         TIMESTAMPTZ,
  closed_at                     TIMESTAMPTZ,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_lead_project_builder FOREIGN KEY (project_id, builder_id) REFERENCES projects(id, builder_id),
  CONSTRAINT chk_lead_phone_e164 CHECK (buyer_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT chk_lead_rejection_reason CHECK (
    status <> 'REJECTED' OR (builder_rejection_reason IS NOT NULL AND length(trim(builder_rejection_reason)) > 0)
  ),
  UNIQUE (id, project_id, builder_id, partner_user_id)
);

-- ATOMIC DUPLICATE-LEAD PREVENTION: Per-project active scope.
-- REJECTED, EXPIRED, and CANCELLED release the lock so buyer can be re-registered.
CREATE UNIQUE INDEX uq_active_lead_per_project_buyer
  ON leads(project_id, buyer_phone_hash)
  WHERE status IN ('SUBMITTED', 'ACCEPTED', 'SITE_VISIT', 'NEGOTIATION', 'BOOKED', 'DISPUTED');

CREATE INDEX idx_leads_builder_inbox ON leads(builder_id, status, sla_due_at);
CREATE INDEX idx_leads_partner ON leads(partner_user_id, status, submitted_at DESC);
CREATE INDEX idx_leads_same_builder_check ON leads(builder_id, buyer_phone_hash);
CREATE INDEX idx_leads_protection_expiry ON leads(protection_expires_at)
  WHERE status IN ('ACCEPTED', 'SITE_VISIT', 'NEGOTIATION');

CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE buyer_consents (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id               UUID NOT NULL UNIQUE REFERENCES leads(id),
  otp_challenge_id      UUID NOT NULL UNIQUE REFERENCES otp_challenges(id),
  buyer_phone_hash      CHAR(64) NOT NULL,
  consent_version       VARCHAR(24) NOT NULL,
  purpose_text_snapshot TEXT NOT NULL,
  notice_language       VARCHAR(10) NOT NULL DEFAULT 'en' REFERENCES languages(code),
  verified_via          consent_channel NOT NULL,
  consented_at          TIMESTAMPTZ NOT NULL,
  ip_address            INET,
  withdrawn_at          TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION fn_protect_buyer_consent()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (
    NEW.lead_id <> OLD.lead_id OR
    NEW.otp_challenge_id <> OLD.otp_challenge_id OR
    NEW.buyer_phone_hash <> OLD.buyer_phone_hash OR
    NEW.consent_version <> OLD.consent_version OR
    NEW.purpose_text_snapshot <> OLD.purpose_text_snapshot OR
    NEW.verified_via <> OLD.verified_via OR
    NEW.notice_language <> OLD.notice_language OR
    NEW.consented_at <> OLD.consented_at OR
    NEW.ip_address IS DISTINCT FROM OLD.ip_address OR
    OLD.withdrawn_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'buyer_consents rows are immutable except setting withdrawn_at once.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_buyer_consent
  BEFORE UPDATE ON buyer_consents FOR EACH ROW EXECUTE FUNCTION fn_protect_buyer_consent();

CREATE TRIGGER trg_no_delete_buyer_consent
  BEFORE DELETE ON buyer_consents FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

-- IMMUTABLE commercial term snapshot attached to every lead at submission time.
CREATE TABLE lead_commercial_terms (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id                     UUID NOT NULL UNIQUE REFERENCES leads(id),
  mandate_id                  UUID NOT NULL REFERENCES commission_mandates(id),
  mandate_version_number      INTEGER NOT NULL,
  commission_route            commission_route NOT NULL,
  builder_commission_bps      INTEGER NOT NULL,
  base_platform_retention_bps INTEGER NOT NULL,
  tier_discounts_allowed      BOOLEAN NOT NULL,
  qualifying_event_snapshot   TEXT NOT NULL,
  payment_timeline_days       INTEGER NOT NULL,
  deductions_note_snapshot    TEXT,
  lead_protection_days        INTEGER NOT NULL,
  builder_sla_hours           INTEGER NOT NULL,
  snapshotted_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_immutable_lead_commercial_terms
  BEFORE UPDATE OR DELETE ON lead_commercial_terms
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

-- Append-only history of every lead status change.
CREATE TABLE lead_status_history (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id       UUID NOT NULL REFERENCES leads(id),
  from_status   lead_status,
  to_status     lead_status NOT NULL,
  actor_user_id UUID REFERENCES users(id),
  actor_role    user_role,
  reason        TEXT,
  metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_lead_status_history_lead ON lead_status_history(lead_id, created_at ASC);

CREATE TRIGGER trg_immutable_lead_status_history
  BEFORE UPDATE OR DELETE ON lead_status_history
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

CREATE TABLE lead_disputes (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_code          VARCHAR(32) NOT NULL UNIQUE DEFAULT (
    'PNX-D-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_dispute_code')::TEXT, 6, '0')
  ),
  lead_id               UUID NOT NULL REFERENCES leads(id),
  raised_by_user_id     UUID NOT NULL REFERENCES users(id),
  competing_lead_id     UUID REFERENCES leads(id),
  category              dispute_category NOT NULL,
  description           TEXT NOT NULL,
  evidence_storage_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  status                dispute_status NOT NULL DEFAULT 'OPEN',
  assigned_admin_id     UUID REFERENCES users(id),
  resolution_note       TEXT,
  resolved_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_disputes_status ON lead_disputes(status, created_at ASC);

CREATE TRIGGER trg_disputes_updated_at
  BEFORE UPDATE ON lead_disputes FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- =============================================================================
-- 6. BOOKINGS, IMMUTABLE TIER SNAPSHOT & APPEND-ONLY COMMISSION LEDGER
-- =============================================================================

CREATE TABLE bookings (
  id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code                    VARCHAR(32) NOT NULL UNIQUE DEFAULT (
    'PNX-B-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_booking_code')::TEXT, 6, '0')
  ),
  lead_id                         UUID NOT NULL UNIQUE,
  project_id                      UUID NOT NULL,
  builder_id                      UUID NOT NULL,
  partner_user_id                 UUID NOT NULL,
  agency_id                       UUID REFERENCES agencies(id),
  unit_identifier                 VARCHAR(120) NOT NULL,
  sale_value_paise                BIGINT NOT NULL CHECK (sale_value_paise > 0),
  booking_amount_paise            BIGINT CHECK (booking_amount_paise IS NULL OR booking_amount_paise >= 0),
  booking_date                    DATE NOT NULL,
  evidence_storage_key            TEXT,
  status                          booking_status NOT NULL DEFAULT 'SUBMITTED',
  verified_by_user_id             UUID REFERENCES users(id),
  verified_at                     TIMESTAMPTZ,
  cancellation_reason             TEXT,
  cancelled_at                    TIMESTAMPTZ,
  -- Tier & commission math locked immutably at BOOKING_VERIFIED
  locked_commission_route         commission_route,
  locked_builder_commission_bps   INTEGER,
  locked_partner_tier             partner_tier_code,
  locked_rolling_bookings_count   INTEGER,
  locked_platform_retention_bps   INTEGER,
  locked_gross_commission_paise   BIGINT,
  locked_platform_share_paise     BIGINT,
  locked_partner_gross_share_paise BIGINT,
  tier_locked_at                  TIMESTAMPTZ,
  created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_booking_lead_consistency FOREIGN KEY (lead_id, project_id, builder_id, partner_user_id)
    REFERENCES leads(id, project_id, builder_id, partner_user_id),
  CONSTRAINT chk_booking_locked_completeness CHECK (
    tier_locked_at IS NULL OR (
      locked_commission_route IS NOT NULL AND
      locked_builder_commission_bps IS NOT NULL AND
      locked_partner_tier IS NOT NULL AND
      locked_rolling_bookings_count IS NOT NULL AND
      locked_platform_retention_bps IS NOT NULL AND
      locked_gross_commission_paise IS NOT NULL AND
      locked_platform_share_paise IS NOT NULL AND
      locked_partner_gross_share_paise IS NOT NULL AND
      locked_platform_share_paise + locked_partner_gross_share_paise = locked_gross_commission_paise
    )
  )
);

CREATE INDEX idx_bookings_tier_window ON bookings(partner_user_id, verified_at DESC)
  WHERE status = 'VERIFIED' AND verified_at IS NOT NULL;
CREATE INDEX idx_bookings_builder ON bookings(builder_id, status);

CREATE OR REPLACE FUNCTION fn_protect_booking_tier_lock()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.tier_locked_at IS NOT NULL AND (
    NEW.tier_locked_at IS DISTINCT FROM OLD.tier_locked_at OR
    NEW.locked_commission_route IS DISTINCT FROM OLD.locked_commission_route OR
    NEW.locked_builder_commission_bps IS DISTINCT FROM OLD.locked_builder_commission_bps OR
    NEW.locked_partner_tier IS DISTINCT FROM OLD.locked_partner_tier OR
    NEW.locked_rolling_bookings_count IS DISTINCT FROM OLD.locked_rolling_bookings_count OR
    NEW.locked_platform_retention_bps IS DISTINCT FROM OLD.locked_platform_retention_bps OR
    NEW.locked_gross_commission_paise IS DISTINCT FROM OLD.locked_gross_commission_paise OR
    NEW.locked_platform_share_paise IS DISTINCT FROM OLD.locked_platform_share_paise OR
    NEW.locked_partner_gross_share_paise IS DISTINCT FROM OLD.locked_partner_gross_share_paise OR
    NEW.sale_value_paise <> OLD.sale_value_paise
  ) THEN
    RAISE EXCEPTION 'Locked booking tier and commission snapshot cannot be overwritten. Use a ledger ADJUSTMENT or CANCELLATION.'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_booking_tier_lock
  BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION fn_protect_booking_tier_lock();

CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- APPEND-ONLY COMMISSION LEDGER (NO mutable wallet balance anywhere!)
CREATE TABLE commission_ledger_entries (
  id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_seq                    BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  booking_id                   UUID NOT NULL REFERENCES bookings(id),
  lead_id                      UUID NOT NULL REFERENCES leads(id),
  partner_user_id              UUID NOT NULL REFERENCES users(id),
  agency_id                    UUID REFERENCES agencies(id),
  commission_route             commission_route NOT NULL,
  entry_type                   ledger_entry_type NOT NULL,
  bucket                       ledger_bucket NOT NULL,
  amount_paise                 BIGINT NOT NULL CHECK (amount_paise <> 0),
  reverses_entry_id            UUID REFERENCES commission_ledger_entries(id),
  reason                       TEXT NOT NULL,
  invoice_reference            VARCHAR(120),
  payment_utr_reference        VARCHAR(120),
  payment_evidence_storage_key TEXT,
  idempotency_key              VARCHAR(128) NOT NULL UNIQUE,
  created_by_user_id           UUID NOT NULL REFERENCES users(id),
  created_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ledger_partner ON commission_ledger_entries(partner_user_id, entry_seq DESC);
CREATE INDEX idx_ledger_booking ON commission_ledger_entries(booking_id, entry_seq ASC);
CREATE INDEX idx_ledger_entry_type ON commission_ledger_entries(entry_type, created_at DESC);

CREATE TRIGGER trg_immutable_commission_ledger
  BEFORE UPDATE OR DELETE ON commission_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

-- Builder-submitted payment proofs. Approval links settlement metadata into a
-- new append-only commission_ledger_entries row; ledger rows are never updated.
CREATE TABLE booking_payment_proofs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id            UUID NOT NULL REFERENCES bookings(id),
  submitted_by          UUID NOT NULL REFERENCES users(id),
  amount_paise          BIGINT NOT NULL CONSTRAINT chk_payment_proof_amount_positive CHECK (amount_paise > 0),
  payment_date          DATE NOT NULL,
  payment_mode          VARCHAR(40) NOT NULL,
  utr_reference         VARCHAR(120) NOT NULL,
  invoice_reference     VARCHAR(120) NOT NULL,
  evidence_storage_key  TEXT NOT NULL,
  status                booking_payment_proof_status NOT NULL DEFAULT 'PENDING',
  reviewed_by           UUID REFERENCES users(id),
  reviewed_at           TIMESTAMPTZ,
  rejection_reason      TEXT,
  settlement_ledger_entry_id UUID REFERENCES commission_ledger_entries(id),
  idempotency_key       VARCHAR(128) NOT NULL UNIQUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_payment_proof_review_state CHECK (
    (status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL AND rejection_reason IS NULL AND settlement_ledger_entry_id IS NULL)
    OR (status = 'APPROVED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NULL AND settlement_ledger_entry_id IS NOT NULL)
    OR (status = 'REJECTED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND rejection_reason IS NOT NULL AND settlement_ledger_entry_id IS NULL)
  )
);

CREATE UNIQUE INDEX uq_booking_payment_proof_utr_active
  ON booking_payment_proofs (UPPER(BTRIM(utr_reference)))
  WHERE status <> 'REJECTED';
CREATE INDEX idx_booking_payment_proofs_booking
  ON booking_payment_proofs(booking_id, created_at DESC);
CREATE INDEX idx_booking_payment_proofs_status
  ON booking_payment_proofs(status, created_at ASC);

CREATE TRIGGER trg_booking_payment_proofs_updated_at
  BEFORE UPDATE ON booking_payment_proofs
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Read-only derived commission summary view (strictly computed from ledger rows)
-- Sign convention:
--   PARTNER_RECEIVABLE: +paise on ESTIMATED/UNDER_VERIFICATION/APPROVED/RECEIVED_FROM_BUILDER
--                       -paise on REVERSAL/CANCELLATION (e.g., reverse ESTIMATED when APPROVED posts)
--   TAX_DEDUCTION:      -paise (TDS deducted from gross partner share)
--   SETTLEMENT_OUTFLOW: -paise (actual net bank transfer paid to partner with UTR)
CREATE VIEW v_partner_commission_summary AS
SELECT
  partner_user_id,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'PARTNER_RECEIVABLE' AND entry_type = 'ESTIMATED'), 0)            AS estimated_raw_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'PARTNER_RECEIVABLE' AND entry_type = 'UNDER_VERIFICATION'), 0)   AS under_verification_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'PARTNER_RECEIVABLE' AND entry_type = 'APPROVED'), 0)             AS approved_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'PARTNER_RECEIVABLE' AND entry_type = 'RECEIVED_FROM_BUILDER'), 0) AS received_from_builder_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'PARTNER_RECEIVABLE' AND entry_type IN ('ADJUSTMENT', 'CANCELLATION', 'REVERSAL')), 0) AS adjustments_reversals_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket = 'TAX_DEDUCTION'), 0)                                               AS tax_deductions_paise,
  COALESCE(ABS(SUM(amount_paise) FILTER (WHERE bucket = 'SETTLEMENT_OUTFLOW' AND entry_type = 'PAID_TO_PARTNER')), 0)  AS paid_out_paise,
  COALESCE(SUM(amount_paise) FILTER (WHERE bucket IN ('PARTNER_RECEIVABLE', 'TAX_DEDUCTION', 'SETTLEMENT_OUTFLOW')), 0) AS net_open_balance_paise
FROM commission_ledger_entries
GROUP BY partner_user_id;

-- =============================================================================
-- 7. PUBLIC INQUIRIES, SUPPORT, NOTIFICATIONS & AUDIT LOGS
-- =============================================================================

CREATE TABLE partnership_inquiries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inquiry_type        inquiry_type NOT NULL,
  full_name           VARCHAR(160) NOT NULL,
  company_name        VARCHAR(200),
  phone_e164          VARCHAR(16) NOT NULL,
  email               CITEXT,
  city_name           VARCHAR(100),
  message             TEXT,
  status              inquiry_status NOT NULL DEFAULT 'NEW',
  assigned_to_user_id UUID REFERENCES users(id),
  grievance_category  grievance_category,
  grievance_ticket_code VARCHAR(32),
  grievance_sla_due_at TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_inquiry_grievance_fields CHECK (
    (grievance_category IS NULL AND grievance_ticket_code IS NULL AND grievance_sla_due_at IS NULL)
    OR (grievance_category IS NOT NULL AND grievance_ticket_code IS NOT NULL AND grievance_sla_due_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_inquiry_grievance_ticket_code
  ON partnership_inquiries(grievance_ticket_code)
  WHERE grievance_ticket_code IS NOT NULL;
CREATE INDEX idx_inquiries_grievance_category
  ON partnership_inquiries(grievance_category, created_at DESC)
  WHERE grievance_category IS NOT NULL;

CREATE TRIGGER trg_inquiries_updated_at
  BEFORE UPDATE ON partnership_inquiries FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Data-rights request workflow. Requests are tracked, never hard-deleted; erasure is
-- handled operationally without deleting GST ledger entries, commission rows or audit logs.
CREATE TABLE data_rights_requests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id   UUID NOT NULL REFERENCES users(id),
  requester_role      user_role NOT NULL,
  lead_id             UUID REFERENCES leads(id),
  request_type        data_rights_request_type NOT NULL,
  status              data_rights_request_status NOT NULL DEFAULT 'PENDING',
  notes               TEXT NOT NULL,
  resolution_notes    TEXT,
  reviewed_by_user_id UUID REFERENCES users(id),
  reviewed_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_data_rights_request_notes CHECK (length(btrim(notes)) >= 3),
  CONSTRAINT chk_data_rights_request_resolution_notes CHECK (
    resolution_notes IS NULL OR length(btrim(resolution_notes)) >= 3
  ),
  CONSTRAINT chk_data_rights_request_tracking CHECK (
    (status = 'PENDING' AND reviewed_by_user_id IS NULL AND reviewed_at IS NULL AND resolution_notes IS NULL)
    OR (status = 'IN_REVIEW' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL)
    OR (status = 'COMPLETED' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL)
    OR (status = 'REJECTED' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL
        AND resolution_notes IS NOT NULL AND length(btrim(resolution_notes)) >= 3)
  )
);

CREATE INDEX idx_data_rights_requests_requester
  ON data_rights_requests(requester_user_id, created_at DESC);
CREATE INDEX idx_data_rights_requests_status
  ON data_rights_requests(status, created_at ASC);
CREATE INDEX idx_data_rights_requests_type
  ON data_rights_requests(request_type, created_at DESC);

CREATE TRIGGER trg_data_rights_requests_updated_at
  BEFORE UPDATE ON data_rights_requests
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_no_delete_data_rights_requests
  BEFORE DELETE ON data_rights_requests
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

CREATE TABLE support_tickets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code       VARCHAR(32) NOT NULL UNIQUE DEFAULT (
    'PNX-T-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_ticket_code')::TEXT, 6, '0')
  ),
  user_id           UUID NOT NULL REFERENCES users(id),
  subject           VARCHAR(200) NOT NULL,
  category          VARCHAR(60) NOT NULL,
  description       TEXT NOT NULL,
  status            ticket_status NOT NULL DEFAULT 'OPEN',
  assigned_admin_id UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_support_tickets_updated_at
  BEFORE UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE notifications (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel      notification_channel NOT NULL,
  template_key VARCHAR(80) NOT NULL,
  title        VARCHAR(200) NOT NULL,
  body         TEXT NOT NULL,
  payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status       notification_status NOT NULL DEFAULT 'QUEUED',
  sent_at      TIMESTAMPTZ,
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user_unread ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;

CREATE TABLE audit_logs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id),
  actor_role    VARCHAR(40),
  action        VARCHAR(100) NOT NULL,
  entity_type   VARCHAR(60) NOT NULL,
  entity_id     TEXT NOT NULL,
  before_json   JSONB,
  after_json    JSONB,
  request_id    VARCHAR(64),
  ip_address    INET,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX idx_audit_actor ON audit_logs(actor_user_id, created_at DESC);

CREATE TRIGGER trg_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

CREATE TABLE rate_limit_buckets (
  bucket_key    TEXT PRIMARY KEY,
  hit_count     INTEGER NOT NULL DEFAULT 1,
  expires_at    TIMESTAMPTZ NOT NULL,
  blocked_until TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rate_limit_buckets_expires ON rate_limit_buckets(expires_at);

-- =============================================================================
-- 8. BASELINE REFERENCE DATA (Safe, idempotent inserts)
-- =============================================================================

INSERT INTO languages (code, name, is_active, display_order) VALUES
  ('en', 'English',  true,  1),
  ('hi', 'Hindi',    true,  2),
  ('gu', 'Gujarati', false, 3)
ON CONFLICT (code) DO NOTHING;

INSERT INTO states (code, name, rera_authority_name, rera_portal_url, requires_qr_on_ads) VALUES
  ('HR', 'Haryana',              'HRERA Gurugram / Panchkula', 'https://haryanarera.gov.in',     false),
  ('DL', 'Delhi',                'Delhi RERA',                 'https://rera.delhi.gov.in',      false),
  ('UP', 'Uttar Pradesh',        'UP RERA',                    'https://www.up-rera.in',         false),
  ('GJ', 'Gujarat',              'GujRERA',                    'https://gujrera.gujarat.gov.in', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO regions (slug, name, is_active, display_order) VALUES
  ('delhi-ncr', 'Delhi NCR', true, 1),
  ('gujarat',   'Gujarat',   true, 2)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO property_categories (slug, name, description, is_active, display_order) VALUES
  ('residential',       'Residential',        'Apartments, builder floors, independent floors and residential projects.', true,  1),
  ('commercial',        'Commercial',         'Offices, shops, SCOs, retail spaces and commercial projects.',              true,  2),
  ('plots-land',        'Plots / Land',       'Residential plots, plotted developments and eligible land opportunities.',  true,  3),
  ('villas-farmhouses', 'Villas / Farmhouses','Independent villas, farmhouse projects and gated premium communities.',     true,  4),
  ('resale',            'Resale',             'Reserved for later phase.',                                                 false, 5),
  ('rental',            'Rental',             'Reserved for later phase.',                                                 false, 6)
ON CONFLICT (slug) DO NOTHING;

-- Launch cities (Delhi NCR + Gujarat hubs and priority markets)
INSERT INTO cities (region_id, state_code, slug, name, is_hub, is_active, display_order)
SELECT r.id, v.state_code, v.slug, v.name, v.is_hub, true, v.ord
FROM (VALUES
  ('delhi-ncr', 'HR', 'gurugram',      'Gurugram',      true,  1),
  ('delhi-ncr', 'DL', 'delhi',         'Delhi',         false, 2),
  ('delhi-ncr', 'UP', 'noida',         'Noida',         false, 3),
  ('delhi-ncr', 'UP', 'greater-noida', 'Greater Noida', false, 4),
  ('delhi-ncr', 'HR', 'faridabad',     'Faridabad',     false, 5),
  ('delhi-ncr', 'HR', 'manesar',       'Manesar',       false, 6),
  ('delhi-ncr', 'HR', 'sohna',         'Sohna',         false, 7),
  ('gujarat',   'GJ', 'ahmedabad',     'Ahmedabad',     true,  8),
  ('gujarat',   'GJ', 'gandhinagar',   'Gandhinagar',   false, 9),
  ('gujarat',   'GJ', 'dholera',       'Dholera',       false, 10),
  ('gujarat',   'GJ', 'vadodara',      'Vadodara',      false, 11),
  ('gujarat',   'GJ', 'surat',         'Surat',         false, 12),
  ('gujarat',   'GJ', 'rajkot',        'Rajkot',        false, 13)
) AS v(region_slug, state_code, slug, name, is_hub, ord)
JOIN regions r ON r.slug = v.region_slug
ON CONFLICT (slug) DO NOTHING;

INSERT INTO partner_tiers_config (tier_code, min_verified_bookings_90d, platform_retention_bps, rolling_window_days, is_active)
SELECT v.tier_code::partner_tier_code, v.min_bookings, v.retention_bps, 90, true
FROM (VALUES
  ('STANDARD', 0,  1000), -- 10.00% platform retention (90% partner)
  ('GOLD',     3,   750), --  7.50% platform retention (92.5% partner)
  ('PLATINUM', 10,  500)  --  5.00% platform retention (95% partner)
) AS v(tier_code, min_bookings, retention_bps)
WHERE NOT EXISTS (
  SELECT 1 FROM partner_tiers_config p WHERE p.tier_code = v.tier_code::partner_tier_code AND p.is_active = true
);
