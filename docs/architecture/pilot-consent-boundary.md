# Pilot consent boundary

The isolated School 01 pilot candidate deliberately disables the PEOS `POST /v1/consents/check` grant lookup. Ordinary active bearer sessions do not establish a trusted source-product identity or authority over a particular parent/learner, and client-supplied product headers cannot provide that evidence.

The endpoint retains session authentication (401 for missing/revoked sessions); authenticated attempts fail closed with 403 and no grant metadata. It does not read the request body or consent grants. It logs only the authenticated actor and denial reason. No environment toggle re-enables the former lookup.

Keep the Atlas cross-product bridge off. Before restoring this endpoint, specify and validate a product-authenticated service credential, current actor authority over the exact learner/guardian/purpose/product scope, revocation checks, and audit and cross-school/cross-family denial regressions. Restore only after independent review; this does not remove or alter stored consent records or the internal consent grant query.
