import { recordAuditEvent } from "../../../../platform/audit/service";
import { getDatabasePool } from "../../../../platform/db/pool";
import { authenticateRequest } from "../../../../platform/session/authenticate";

// Pilot boundary: a normal PEOS session does not establish product-service
// authority or a current relationship to a consent subject. A caller-provided
// source-product header is not an identity credential. Until those guarantees
// exist, this endpoint must not look up or disclose any grant metadata.
export async function POST(request: Request): Promise<Response> {
  const session = await authenticateRequest(request);
  const headers = { "Cache-Control": "private, no-store" };
  if (!session) return Response.json({ error: "UNAUTHENTICATED" }, { status: 401, headers });

  // Audit the authenticated actor only, without consuming or recording
  // unverified subject IDs or free-text request metadata.
  await recordAuditEvent(getDatabasePool(), {
    actorPersonId: session.personId,
    action: "consent.check",
    resourceType: "Consent",
    decision: "DENY",
    reason: "product_authority_unverified",
  });
  return Response.json({ error: "CONSENT_CHECK_UNAVAILABLE" }, { status: 403, headers });
}
