import { randomBytes } from "node:crypto";
import type { Pool } from "pg";

import { recordAuditEvent } from "../audit/service";
import { hashBearerToken, type IntrospectedSession } from "../session/service";
import type { ExternalIdentityVerifier } from "./oidcVerifier";
import { provisionVerifiedIdentity, provisionVerifiedIdentityInTransaction } from "./selfSignup";
import { assertStaffInvitationBootstrap, inviteTokenSchema, transaction, AdminError } from "../../domains/school-admin/service";
import { verifiedExternalRecipientEmail } from "../../domains/school-admin/recipient";

type InvitationBootstrap = {
  token: string;
  config: { issuer: string; audience: string; jwksUrl: string; publishableKey: string };
  fetchImpl?: typeof fetch;
};

export type SessionExchangeResult = {
  accessToken: string;
  tokenType: "Bearer";
  session: IntrospectedSession;
};

export async function exchangeExternalIdentity(
  pool: Pool,
  verifier: ExternalIdentityVerifier,
  externalToken: string,
  sessionIssuer: string,
  ttlSeconds: number,
  now = new Date(),
  allowSelfSignup = false,
  invitation?: InvitationBootstrap,
): Promise<SessionExchangeResult | null> {
  const identity = await verifier.verify(externalToken);
  const resolved = await pool.query<{
    account_id: string;
    person_id: string;
  }>(
    `
      SELECT a.id AS account_id, a.person_id
      FROM identity.credential_identities ci
      JOIN identity.accounts a ON a.id = ci.account_id
      JOIN identity.persons p ON p.id = a.person_id
      WHERE ci.provider = $1
        AND ci.provider_subject = $2
        AND a.status = 'ACTIVE'
        AND p.status = 'ACTIVE'
      LIMIT 1
    `,
    [identity.provider, identity.subject],
  );

  if (!resolved.rows[0] && invitation) {
    // A supplied invitation is not authority: validate the signed, non-anonymous identity,
    // fresh confirmed email, exact token and current issuer before provisioning any account.
    try {
      if (!identity.selfSignupAllowed || !inviteTokenSchema.safeParse(invitation.token).success) {
        throw new AdminError("INVITATION_UNAVAILABLE", 403);
      }
      const email = await verifiedExternalRecipientEmail(identity, externalToken, invitation.config, invitation.fetchImpl);
      return await transaction(pool, async db => {
        const grant = await assertStaffInvitationBootstrap(db, invitation.token, email);
        const candidate = await provisionVerifiedIdentityInTransaction(db, identity.provider, identity.subject, grant);
        if (!candidate) throw new AdminError("INVITATION_UNAVAILABLE", 403);
        // Account and session are atomic; no invitation is consumed and no role is assigned yet.
        return issueSession(db, candidate, identity.provider, sessionIssuer, ttlSeconds, now);
      });
    } catch (error) {
      if (error instanceof AdminError) {
        await recordAuditEvent(pool, {
          action: "SESSION_EXCHANGE", resourceType: "CREDENTIAL_IDENTITY", decision: "DENY",
          reason: "staff_invitation_bootstrap_denied", metadata: { provider: identity.provider },
        });
      }
      throw error;
    }
  }

  const row = resolved.rows[0] ?? (allowSelfSignup && identity.selfSignupAllowed
    ? await provisionVerifiedIdentity(pool, identity.provider, identity.subject)
    : null);
  if (!row) {
    await recordAuditEvent(pool, {
      action: "SESSION_EXCHANGE",
      resourceType: "CREDENTIAL_IDENTITY",
      decision: "DENY",
      reason: "credential_identity_not_provisioned",
      metadata: { provider: identity.provider },
    });
    return null;
  }

  return issueSession(pool, row, identity.provider, sessionIssuer, ttlSeconds, now);
}

async function issueSession(
  pool: Pick<Pool, "query">, row: { account_id: string; person_id: string },
  provider: string, sessionIssuer: string, ttlSeconds: number, now: Date,
): Promise<SessionExchangeResult> {
  const accessToken = randomBytes(32).toString("base64url");
  const issuedAt = new Date(now);
  const expiresAt = new Date(issuedAt.getTime() + ttlSeconds * 1000);

  const inserted = await pool.query<{ session_id: string }>(
    `
      INSERT INTO session.sessions(account_id, token_hash, issuer, issued_at, expires_at)
      VALUES ($1,$2,$3,$4,$5)
      RETURNING id AS session_id
    `,
    [row.account_id, hashBearerToken(accessToken), sessionIssuer, issuedAt, expiresAt],
  );

  const sessionId = inserted.rows[0]?.session_id;
  if (!sessionId) throw new Error("PEOS session insert returned no id");

  await recordAuditEvent(pool, {
    actorPersonId: row.person_id,
    action: "SESSION_EXCHANGE",
    resourceType: "SESSION",
    resourceId: sessionId,
    decision: "ALLOW",
    reason: "verified_external_identity",
    metadata: { provider, issuer: sessionIssuer },
  });

  return {
    accessToken,
    tokenType: "Bearer",
    session: {
      sessionId,
      personId: row.person_id,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    },
  };
}
