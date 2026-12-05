-- Proposal only; no issuing endpoint, no role grants.
CREATE TABLE organisation.school_provisioning_authorizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 registration_id uuid NOT NULL REFERENCES organisation.school_registration_requests(id),
 registration_revision integer NOT NULL CHECK(registration_revision>0),
 founder_person_id uuid NOT NULL REFERENCES identity.persons(id),
 session_reference_hash text NOT NULL CHECK(session_reference_hash ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '5 minutes'),
 CHECK(consumed_at IS NULL OR (consumed_at>=issued_at AND consumed_at<expires_at))
);
CREATE TABLE organisation.school_provisioning_outcomes (
 registration_id uuid PRIMARY KEY REFERENCES organisation.school_registration_requests(id),
 registration_revision integer NOT NULL CHECK(registration_revision>0),
 school_id uuid NOT NULL UNIQUE REFERENCES organisation.organisations(id),
 nominee_person_id uuid NOT NULL REFERENCES identity.persons(id),
 authorization_id uuid NOT NULL UNIQUE REFERENCES organisation.school_provisioning_authorizations(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE client_role text; table_name text;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['school_provisioning_authorizations','school_provisioning_outcomes'] LOOP
  EXECUTE format('ALTER TABLE organisation.%I ENABLE ROW LEVEL SECURITY',table_name);
  EXECUTE format('REVOKE ALL ON organisation.%I FROM PUBLIC',table_name);
  FOREACH client_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=client_role) THEN
    EXECUTE format('REVOKE ALL ON organisation.%I FROM %I',table_name,client_role);
   END IF;
  END LOOP;
 END LOOP;
END $$;
-- Future transaction must verify session freshness, matching registration/revision,
-- founder authority, nominee and duplicate identity; consume authorization atomically.
