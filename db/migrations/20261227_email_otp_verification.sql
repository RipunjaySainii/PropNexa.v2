-- Additive, idempotent migration: Email OTP verification for signup and sign-in.
-- Safe to run repeatedly against databases created from older schema.sql files.
--
-- Notes:
--   * otp_purpose is intentionally left unchanged; email auth OTPs reuse SIGNUP
--     and LOGIN. BUYER_CONSENT remains phone-only.
--   * The existing phone-only CHECK constraint on otp_challenges is replaced by
--     a channel/identity consistency CHECK.
--   * users.email_verified_at is added once and existing users with an email are
--     backfilled from created_at only at the moment the column is introduced, so
--     later unverified signups are never accidentally marked verified on reruns.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'otp_challenges'
      AND column_name = 'channel'
  ) THEN
    ALTER TABLE otp_challenges
      ADD COLUMN channel VARCHAR(10) NOT NULL DEFAULT 'PHONE';
  END IF;
END
$$;

ALTER TABLE otp_challenges
  ALTER COLUMN channel SET DEFAULT 'PHONE',
  ALTER COLUMN phone_e164 DROP NOT NULL;

ALTER TABLE otp_challenges
  ADD COLUMN IF NOT EXISTS email CITEXT;

ALTER TABLE otp_challenges
  DROP CONSTRAINT IF EXISTS chk_otp_phone_e164;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_otp_channel'
      AND conrelid = 'otp_challenges'::regclass
  ) THEN
    ALTER TABLE otp_challenges
      ADD CONSTRAINT chk_otp_channel CHECK (channel IN ('PHONE', 'EMAIL'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_otp_channel_identity'
      AND conrelid = 'otp_challenges'::regclass
  ) THEN
    ALTER TABLE otp_challenges
      ADD CONSTRAINT chk_otp_channel_identity CHECK (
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
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_otp_buyer_consent_channel'
      AND conrelid = 'otp_challenges'::regclass
  ) THEN
    ALTER TABLE otp_challenges
      ADD CONSTRAINT chk_otp_buyer_consent_channel CHECK (
        purpose <> 'BUYER_CONSENT' OR channel = 'PHONE'
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_otp_challenges_email_lookup
  ON otp_challenges(email, purpose, created_at DESC)
  WHERE channel = 'EMAIL';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND column_name = 'email_verified_at'
  ) THEN
    ALTER TABLE users
      ADD COLUMN email_verified_at TIMESTAMPTZ;

    UPDATE users
    SET email_verified_at = created_at
    WHERE email IS NOT NULL;
  END IF;
END
$$;
