-- Additive, idempotent migration: persisted booking payment proofs.
-- Safe to run repeatedly against databases created from older schema.sql files.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'booking_payment_proof_status'
      AND n.nspname = current_schema()
  ) THEN
    CREATE TYPE booking_payment_proof_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS booking_payment_proofs (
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

CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_payment_proof_utr_active
  ON booking_payment_proofs (UPPER(BTRIM(utr_reference)))
  WHERE status <> 'REJECTED';
CREATE INDEX IF NOT EXISTS idx_booking_payment_proofs_booking
  ON booking_payment_proofs(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_payment_proofs_status
  ON booking_payment_proofs(status, created_at ASC);

DROP TRIGGER IF EXISTS trg_booking_payment_proofs_updated_at ON booking_payment_proofs;
CREATE TRIGGER trg_booking_payment_proofs_updated_at
  BEFORE UPDATE ON booking_payment_proofs
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
