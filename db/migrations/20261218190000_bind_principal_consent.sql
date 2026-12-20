-- Bind rehearsal consent to both the verified credential and its account.
-- An absent, removed, or relinked binding requires fresh confirmation.
ALTER TABLE organisation.school_registration_requests
  ADD COLUMN principal_confirmed_credential_id uuid,
  ADD COLUMN principal_confirmed_account_id uuid,
  ADD CONSTRAINT school_registration_consent_binding_pair
    CHECK ((principal_confirmed_credential_id IS NULL) = (principal_confirmed_account_id IS NULL));
