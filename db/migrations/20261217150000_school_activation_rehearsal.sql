-- Verified principal consent and the result of a separate, atomic activation.
-- The existing RLS, privileges, and role assignments are unchanged by this migration.
ALTER TABLE organisation.school_registration_requests
  DROP CONSTRAINT school_registration_requests_status_check,
  ADD CONSTRAINT school_registration_requests_status_check
    CHECK (status IN ('SUBMITTED','IN_REVIEW','MORE_INFORMATION_REQUIRED','DECLINED','WITHDRAWN','ACTIVATED')),
  ADD COLUMN principal_confirmed_at timestamptz,
  ADD COLUMN principal_confirmed_revision integer,
  ADD COLUMN activated_school_id uuid UNIQUE REFERENCES organisation.organisations(id),
  ADD CONSTRAINT school_registration_consent_pair
    CHECK ((principal_confirmed_at IS NULL) = (principal_confirmed_revision IS NULL)),
  ADD CONSTRAINT school_registration_activation_pair
    CHECK ((status = 'ACTIVATED') = (activated_school_id IS NOT NULL));
