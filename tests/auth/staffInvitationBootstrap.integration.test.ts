import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import { acceptInvitation, createInvitation, revokeInvitation } from "../../domains/school-admin/service";
import { verifiedRecipient } from "../../domains/school-admin/recipient";
import { exchangeExternalIdentity } from "../../platform/auth/sessionExchange";

test("first-time verified staff invitation bootstraps only identity/session with signup off; acceptance grants the exact role", { skip: !process.env.CI || !process.env.DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const school = randomUUID(), issuerPerson = randomUUID();
  const issuer = `https://issuer.example.test/${randomUUID()}`;
  const config = { issuer, audience: "authenticated", jwksUrl: `${issuer}/keys`, publishableKey: "public-test" };
  const address = "teacher@example.test";
  const verifier = (subject: string, selfSignupAllowed = true) => ({
    verify: async () => ({ provider: issuer, subject, selfSignupAllowed }),
  });
  const proof = (subject: string, email = address, confirmed = true): typeof fetch => async (url, options) => {
    assert.equal(url, `${issuer}/user`);
    assert.equal(new Headers(options?.headers).get("authorization"), "Bearer verified-token");
    assert.equal(options?.cache, "no-store");
    return Response.json({ id: subject, email, email_confirmed_at: confirmed ? "2027-01-02T12:00:00Z" : null, is_anonymous: false });
  };
  const exchange = (subject: string, token: string, email = address, confirmed = true, eligible = true, sessionIssuer = "test") =>
    exchangeExternalIdentity(pool, verifier(subject, eligible), "verified-token", sessionIssuer, 900, new Date(), false,
      { token, config, fetchImpl: proof(subject, email, confirmed) });
  const peopleCreated = async () => Number((await pool.query("SELECT count(*)::int AS count FROM identity.credential_identities WHERE provider=$1", [issuer])).rows[0].count);

  try {
    await pool.query("INSERT INTO identity.persons(id) VALUES($1)", [issuerPerson]);
    await pool.query("INSERT INTO organisation.organisations(id,organisation_type,display_name) VALUES($1,'SCHOOL','CI invitation-only synthetic')", [school]);
    await pool.query("INSERT INTO organisation.memberships(person_id,organisation_id,membership_type) VALUES($1,$2,'STAFF')", [issuerPerson, school]);
    await pool.query("INSERT INTO access.role_assignments(person_id,organisation_id,role_id) SELECT $1,$2,id FROM access.roles WHERE code='PRINCIPAL'", [issuerPerson, school]);

    assert.equal(await exchangeExternalIdentity(pool, verifier("no-invite"), "verified-token", "test", 900), null);
    const invitation = await createInvitation(pool, issuerPerson, school, { email: address, roleCode: "TEACHER" });
    const expired = await createInvitation(pool, issuerPerson, school, { email: "expired@example.test", roleCode: "TEACHER" });
    await pool.query("UPDATE organisation.staff_invitations SET created_at=now()-interval '8 days',expires_at=now()-interval '1 second' WHERE id=$1", [expired.id]);
    const revoked = await createInvitation(pool, issuerPerson, school, { email: "revoked@example.test", roleCode: "TEACHER" });
    await revokeInvitation(pool, issuerPerson, school, revoked.id);
    await assert.rejects(exchange("wrong-mail", invitation.token, "outsider@example.test"), /INVITED_EMAIL_REQUIRED/);
    await assert.rejects(exchange("unconfirmed", invitation.token, address, false), /VERIFIED_RECIPIENT_REQUIRED/);
    await assert.rejects(exchange("anonymous", invitation.token, address, true, false), /INVITATION_UNAVAILABLE/);
    await assert.rejects(exchange("malformed", "short"), /INVITATION_UNAVAILABLE/);
    await assert.rejects(exchange("expired", expired.token, "expired@example.test"), /INVITATION_UNAVAILABLE/);
    await assert.rejects(exchange("revoked", revoked.token, "revoked@example.test"), /INVITATION_UNAVAILABLE/);
    const adminInvite = await createInvitation(pool, issuerPerson, school, { email: "admin@example.test", roleCode: "SCHOOL_ADMINISTRATOR" });
    await pool.query("UPDATE access.role_assignments SET status='ENDED' WHERE person_id=$1 AND organisation_id=$2", [issuerPerson, school]);
    await assert.rejects(exchange("demoted", adminInvite.token, "admin@example.test"), /SCHOOL_ADMIN_REQUIRED|SCHOOL_PRINCIPAL_REQUIRED/);
    await pool.query("UPDATE access.role_assignments SET status='ACTIVE' WHERE person_id=$1 AND organisation_id=$2", [issuerPerson, school]);
    assert.equal(await peopleCreated(), 0);

    // Reviewer links must never bootstrap a new staff identity or bypass the current-staff
    // prerequisite, even when Finance invitations are explicitly enabled.
    const previousFinanceInvitations = process.env.PEOS_FINANCE_INVITATIONS_ENABLED;
    process.env.PEOS_FINANCE_INVITATIONS_ENABLED = "true";
    try {
      const reviewer = await createInvitation(pool, issuerPerson, school, {
        email: "reviewer@example.test", roleCode: "FINANCE_AUDIT_REVIEWER",
      });
      await assert.rejects(exchange("first-reviewer", reviewer.token, "reviewer@example.test"), /INVITATION_UNAVAILABLE/);
      assert.equal(await peopleCreated(), 0);
      const stillPending = await pool.query("SELECT accepted_at,accepted_by FROM organisation.staff_invitations WHERE id=$1", [reviewer.id]);
      assert.equal(stillPending.rows[0].accepted_at, null);
      assert.equal(stillPending.rows[0].accepted_by, null);
    } finally {
      if (previousFinanceInvitations === undefined) delete process.env.PEOS_FINANCE_INVITATIONS_ENABLED;
      else process.env.PEOS_FINANCE_INVITATIONS_ENABLED = previousFinanceInvitations;
    }

    // A session write failure after identity insertion must roll back the identity and its audit.
    await assert.rejects(exchange("rollback", invitation.token, address, true, true, null as unknown as string), /null value/i);
    assert.equal(await peopleCreated(), 0);

    const sessions = await Promise.all([exchange("first-user", invitation.token), exchange("first-user", invitation.token)]);
    assert.ok(sessions[0] && sessions[1]);
    const personId = sessions[0].session.personId;
    assert.equal(sessions[1].session.personId, personId);
    assert.equal(await peopleCreated(), 1);
    assert.equal((await pool.query("SELECT id FROM organisation.memberships WHERE person_id=$1", [personId])).rowCount, 0);
    assert.equal((await pool.query("SELECT id FROM access.role_assignments WHERE person_id=$1", [personId])).rowCount, 0);
    const pending = await pool.query("SELECT accepted_at,accepted_by FROM organisation.staff_invitations WHERE id=$1", [invitation.id]);
    assert.equal(pending.rows[0].accepted_at, null);
    assert.equal(pending.rows[0].accepted_by, null);

    // The browser's explicit Accept step verifies current provider proof again and grants the invited role only.
    const email = await verifiedRecipient(pool, personId, "verified-token", config, proof("first-user"), verifier("first-user"));
    assert.equal((await acceptInvitation(pool, personId, email, invitation.token)).schoolId, school);
    const roles = await pool.query("SELECT r.code FROM access.role_assignments ra JOIN access.roles r ON r.id=ra.role_id WHERE ra.person_id=$1 AND ra.organisation_id=$2", [personId, school]);
    assert.deepEqual(roles.rows.map(row => row.code), ["TEACHER"]);
    assert.equal((await pool.query("SELECT id FROM organisation.teacher_assignments WHERE teacher_person_id=$1", [personId])).rowCount, 0);
    await assert.rejects(acceptInvitation(pool, personId, email, invitation.token), /INVITATION_UNAVAILABLE/);
    await assert.rejects(exchange("replay", invitation.token), /INVITATION_UNAVAILABLE/);
    assert.equal(await peopleCreated(), 1);

    const audit = await pool.query("SELECT action,metadata FROM audit.events WHERE actor_person_id=$1 OR (action='SESSION_EXCHANGE' AND metadata->>'provider'=$2)", [personId, issuer]);
    assert.equal(audit.rows.filter(row => row.action === "IDENTITY_INVITATION_BOOTSTRAP").length, 1);
    assert.equal(audit.rows.filter(row => row.action === "school.invitation.accept").length, 1);
    assert.ok(!JSON.stringify(audit.rows).includes(invitation.token));
    assert.ok(!JSON.stringify(audit.rows).includes(address));

    // Existing locked identities cannot be resurrected with a valid different invitation.
    await pool.query("UPDATE identity.accounts SET status='DISABLED' WHERE person_id=$1", [personId]);
    const replacementInvite = await createInvitation(pool, issuerPerson, school, { email: address, roleCode: "TEACHER" });
    await assert.rejects(exchange("first-user", replacementInvite.token), /INVITATION_UNAVAILABLE/);
    assert.equal(await peopleCreated(), 1);
  } finally {
    const credentials = await pool.query("SELECT ci.id, a.id AS account_id, a.person_id FROM identity.credential_identities ci JOIN identity.accounts a ON a.id=ci.account_id WHERE ci.provider=$1", [issuer]);
    const people = [issuerPerson, ...credentials.rows.map(row => row.person_id)];
    await pool.query("DELETE FROM organisation.staff_invitations WHERE school_id=$1", [school]);
    await pool.query("DELETE FROM access.role_assignments WHERE person_id=ANY($1::uuid[])", [people]);
    await pool.query("DELETE FROM organisation.memberships WHERE organisation_id=$1", [school]);
    await pool.query("DELETE FROM audit.events WHERE actor_person_id=ANY($1::uuid[]) OR (action='SESSION_EXCHANGE' AND metadata->>'provider'=$2)", [people, issuer]);
    for (const row of credentials.rows) {
      await pool.query("DELETE FROM session.sessions WHERE account_id=$1", [row.account_id]);
      await pool.query("DELETE FROM identity.credential_identities WHERE id=$1", [row.id]);
      await pool.query("DELETE FROM identity.accounts WHERE id=$1", [row.account_id]);
    }
    await pool.query("DELETE FROM organisation.organisations WHERE id=$1", [school]);
    await pool.query("DELETE FROM identity.persons WHERE id=ANY($1::uuid[])", [people]);
    await pool.end();
  }
});
