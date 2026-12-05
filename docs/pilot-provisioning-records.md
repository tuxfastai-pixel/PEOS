# Trusted school provisioning records

Proposed design, not a live authority mechanism. The eligibility prototype is not an API input schema.

- Bind each verification record to registration ID, exact revision, canonical nominee person ID, reviewer identity, timestamp and restricted evidence reference. Record school identity and mandate separately. Changes to application or nominee invalidate prior verification.
- Nominee acceptance must originate from the authenticated nominee, not the applicant or reviewer. Resolve confirmed email using the existing verified identity contract; never link by email alone.
- Step-up must be verified server-side against a fresh authenticated session and bound to the intended provisioning operation. Until a reviewed step-up contract exists, deny activation.
- Recheck current founder authority, active nominee, independent reviewer, registration revision and verification records inside the provisioning transaction. Lock registration and relevant authority records. Serialize duplicate identity checks across all school creation paths; name alone is not a unique identity.
- Persist one canonical provisioning outcome per registration with a unique constraint. Retry returns the existing outcome only after authorization and matching intent. Create school, scoped STAFF membership, PRINCIPAL role, registration linkage and audit atomically; never grant global founder authority or teacher class assignment implicitly.
- No raw evidence, tokens or identity documents in audit metadata. Define retention and restricted access before evidence collection.
- Tests must cover stale verification, wrong nominee, expired step-up, revoked reviewer, concurrent duplicate approval, rollback, retry and cross-school denial. No production database operations until release approval.
