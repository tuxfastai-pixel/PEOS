-- Existing sessions remain valid for ordinary operations; NULL denies sensitive operations.
ALTER TABLE session.sessions ADD COLUMN provider_session_reference_hash text;
ALTER TABLE session.sessions ADD CONSTRAINT sessions_provider_reference_hash_format
 CHECK (provider_session_reference_hash IS NULL OR provider_session_reference_hash ~ '^[0-9a-f]{64}$');
-- No new client grants. Populate only from verified provider claims during server exchange.
