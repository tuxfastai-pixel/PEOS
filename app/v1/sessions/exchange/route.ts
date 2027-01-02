import { exchangeExternalIdentity } from "../../../../platform/auth/sessionExchange";
import { OidcIdentityVerifier } from "../../../../platform/auth/oidcVerifier";
import { readServerEnvironment } from "../../../../platform/config/env";
import { getDatabasePool } from "../../../../platform/db/pool";
import { readBearerToken } from "../../../../platform/session/service";
import { errors as joseErrors } from "jose";
import { AdminError, inviteTokenSchema } from "../../../../domains/school-admin/service";
import { recipientConfiguration } from "../../../../domains/school-admin/recipient";

type RequiredOidcConfiguration = {
  OIDC_ISSUER: string;
  OIDC_AUDIENCE: string;
  OIDC_JWKS_URL: string;
  PEOS_SESSION_ISSUER: string;
  PEOS_SESSION_TTL_SECONDS: number;
  PEOS_ALLOW_SELF_SIGNUP: "true" | "false";
};

function requireOidcConfiguration(): RequiredOidcConfiguration {
  const env = readServerEnvironment();
  if (!env.OIDC_ISSUER || !env.OIDC_AUDIENCE || !env.OIDC_JWKS_URL) {
    throw new Error("PEOS OIDC authentication is not configured");
  }

  return {
    OIDC_ISSUER: env.OIDC_ISSUER,
    OIDC_AUDIENCE: env.OIDC_AUDIENCE,
    OIDC_JWKS_URL: env.OIDC_JWKS_URL,
    PEOS_SESSION_ISSUER: env.PEOS_SESSION_ISSUER,
    PEOS_SESSION_TTL_SECONDS: env.PEOS_SESSION_TTL_SECONDS,
    PEOS_ALLOW_SELF_SIGNUP: env.PEOS_ALLOW_SELF_SIGNUP,
  };
}

export async function POST(request: Request): Promise<Response> {
  const externalToken = readBearerToken(request);
  if (!externalToken) {
    return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  const env = requireOidcConfiguration();
  const verifier = new OidcIdentityVerifier(env.OIDC_ISSUER, env.OIDC_AUDIENCE, env.OIDC_JWKS_URL);

  try {
    const invitationToken = request.headers.get("x-psg-staff-invitation");
    let invitation;
    if (invitationToken !== null) {
      if (!inviteTokenSchema.safeParse(invitationToken).success) {
        return Response.json({ error: "IDENTITY_NOT_PROVISIONED" }, { status: 403 });
      }
      invitation = { token: invitationToken, config: recipientConfiguration() };
    }
    const result = await exchangeExternalIdentity(
      getDatabasePool(),
      verifier,
      externalToken,
      env.PEOS_SESSION_ISSUER,
      env.PEOS_SESSION_TTL_SECONDS,
      new Date(),
      env.PEOS_ALLOW_SELF_SIGNUP === "true",
      invitation,
    );

    if (!result) {
      return Response.json({ error: "IDENTITY_NOT_PROVISIONED" }, { status: 403 });
    }

    return Response.json(result, {
      status: 201,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AdminError) {
      // Avoid revealing whether a private invitation exists or who its recipient is.
      if (error.status === 503) return Response.json({ error: "PEOS_UNAVAILABLE" }, { status: 503 });
      return Response.json({ error: "IDENTITY_NOT_PROVISIONED" }, { status: 403 });
    }
    if (error instanceof joseErrors.JOSEError || (error instanceof Error && /JWT|JWKS|OIDC|signature|issuer|audience/i.test(error.message))) {
      console.error("PEOS_OIDC_EXCHANGE", { outcome: "token_rejected", category: error instanceof joseErrors.JOSEError ? "jose_verification" : "oidc_verification" });
      return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
    }
    throw error;
  }
}
