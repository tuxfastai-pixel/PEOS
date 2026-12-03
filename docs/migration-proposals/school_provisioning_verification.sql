-- Proposal only. No authority grants, no client policies.
CREATE TABLE organisation.school_provisioning_verifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 registration_id uuid NOT NULL REFERENCES organisation.school_registration_requests(id),
 registration_revision integer NOT NULL CHECK (registration_revision > 0),
 nominee_person_id uuid NOT NULL REFERENCES identity.persons(id),
 reviewer_person_id uuid NOT NULL REFERENCES identity.persons(id),
 verification_kind text NOT NULL CHECK (verification_kind IN ('SCHOOL_IDENTITY','PRINCIPAL_MANDATE')),
 evidence_reference varchar(200) NOT NULL CHECK (char_length(btrim(evidence_reference)) BETWEEN 1 AND 200),
 verified_at timestamptz NOT NULL DEFAULT now(),
 CHECK (reviewer_person_id <> nominee_person_id),
 UNIQUE (registration_id, registration_revision, nominee_person_id, verification_kind)
);
ALTER TABLE organisation.school_provisioning_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON organisation.school_provisioning_verifications FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
 FOREACH client_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=client_role) THEN
   EXECUTE format('REVOKE ALL ON organisation.school_provisioning_verifications FROM %I',client_role);
  END IF;
 END LOOP;
END $$;
-- Requester independence, current reviewer authority, evidence validity,
-- revocation and revision matching must be enforced by the future server transaction.
-- No endpoint may consume these records until those checks are implemented.
