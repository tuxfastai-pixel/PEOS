-- Proposal only; acceptance does not grant school authority.
CREATE TABLE organisation.school_nominee_acceptances (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 registration_id uuid NOT NULL REFERENCES organisation.school_registration_requests(id),
 registration_revision integer NOT NULL CHECK (registration_revision > 0),
 nominee_person_id uuid NOT NULL REFERENCES identity.persons(id),
 accepted_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(registration_id,registration_revision,nominee_person_id)
);
ALTER TABLE organisation.school_nominee_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON organisation.school_nominee_acceptances FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
 FOREACH client_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=client_role) THEN
   EXECUTE format('REVOKE ALL ON organisation.school_nominee_acceptances FROM %I',client_role);
  END IF;
 END LOOP;
END $$;
-- Server-side authenticated nominee binding and revocation checks required.
