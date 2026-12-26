-- Additive, idempotent migration: structured grievances, consent withdrawal
-- tracking and data-rights request queue.
-- Safe to run repeatedly against databases created from older schema.sql files.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'grievance_category'
      AND n.nspname = current_schema()
  ) THEN
    CREATE TYPE grievance_category AS ENUM (
      'DATA_PRIVACY',
      'CONSENT_WITHDRAWAL',
      'COMMISSION',
      'BOOKING',
      'RERA_DISCLOSURE',
      'OTHER'
    );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'data_rights_request_type'
      AND n.nspname = current_schema()
  ) THEN
    CREATE TYPE data_rights_request_type AS ENUM ('ERASURE', 'CORRECTION', 'CONSENT_WITHDRAWAL');
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'data_rights_request_status'
      AND n.nspname = current_schema()
  ) THEN
    CREATE TYPE data_rights_request_status AS ENUM ('PENDING', 'IN_REVIEW', 'COMPLETED', 'REJECTED');
  END IF;
END
$$;

CREATE SEQUENCE IF NOT EXISTS seq_grievance_code START 1001;

ALTER TABLE partnership_inquiries
  ADD COLUMN IF NOT EXISTS grievance_category grievance_category,
  ADD COLUMN IF NOT EXISTS grievance_ticket_code VARCHAR(32),
  ADD COLUMN IF NOT EXISTS grievance_sla_due_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_inquiry_grievance_fields'
      AND conrelid = 'partnership_inquiries'::regclass
  ) THEN
    ALTER TABLE partnership_inquiries
      ADD CONSTRAINT chk_inquiry_grievance_fields CHECK (
        (grievance_category IS NULL AND grievance_ticket_code IS NULL AND grievance_sla_due_at IS NULL)
        OR (grievance_category IS NOT NULL AND grievance_ticket_code IS NOT NULL AND grievance_sla_due_at IS NOT NULL)
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inquiry_grievance_ticket_code
  ON partnership_inquiries(grievance_ticket_code)
  WHERE grievance_ticket_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_inquiries_grievance_category
  ON partnership_inquiries(grievance_category, created_at DESC)
  WHERE grievance_category IS NOT NULL;

CREATE TABLE IF NOT EXISTS data_rights_requests (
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

CREATE INDEX IF NOT EXISTS idx_data_rights_requests_requester
  ON data_rights_requests(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_data_rights_requests_status
  ON data_rights_requests(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_data_rights_requests_type
  ON data_rights_requests(request_type, created_at DESC);

DROP TRIGGER IF EXISTS trg_data_rights_requests_updated_at ON data_rights_requests;
CREATE TRIGGER trg_data_rights_requests_updated_at
  BEFORE UPDATE ON data_rights_requests
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_no_delete_data_rights_requests ON data_rights_requests;
CREATE TRIGGER trg_no_delete_data_rights_requests
  BEFORE DELETE ON data_rights_requests
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();
