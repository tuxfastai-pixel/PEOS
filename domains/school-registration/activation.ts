import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AdminError, transaction } from "../school-admin/service";
import { assertFounder } from "../founder/service";
import { isSchoolActivationEnabled } from "./activationGate";
import type { VerifiedRecipientBinding } from "../school-admin/recipient";

export const consentInput = z.object({
  revision: z.number().int().positive(),
  confirmed: z.literal(true),
}).strict();

export const activateInput = z.object({
  revision: z.number().int().positive(),
  authorityVerified: z.literal(true),
  // An opaque test proof reference only; never a document, name, or ID number.
  verificationRef: z.string().trim().regex(/^TEST-[A-Z0-9]{6,24}$/),
}).strict();

type RequestRow = {
  requester_person_id: string;
  applicant_role: string;
  status: string;
  revision: number;
  principal_email: string;
  school_name: string;
  emis: string;
  activated_school_id: string | null;
  consent_current: boolean;
  principal_confirmed_credential_id: string | null;
  principal_confirmed_account_id: string | null;
};

function requireEnabled(id: string) {
  if (!isSchoolActivationEnabled(id)) throw new AdminError("SCHOOL_ACTIVATION_UNAVAILABLE", 404);
}

async function requireRehearsalDatabase(db: PoolClient) {
  // The preview flag alone must not enable writes on a mistakenly paired database.
  const expected = process.env.NODE_ENV === "test" ? "peos_test" : "peos_school_activation_rehearsal";
  const result = await db.query<{name:string}>("SELECT current_database() AS name");
  if (result.rows[0]?.name !== expected) throw new AdminError("SCHOOL_ACTIVATION_UNAVAILABLE", 503);
}

async function lockRequest(db: PoolClient, id: string): Promise<RequestRow> {
  const result = await db.query<RequestRow>(`
    SELECT requester_person_id,applicant_role,status,revision,principal_email,school_name,
           lower(btrim(coalesce(proposed_profile->>'emisNumber',''))) AS emis,activated_school_id,
           principal_confirmed_credential_id,principal_confirmed_account_id,
           coalesce(principal_confirmed_revision=revision AND
             principal_confirmed_at >= now()-interval '30 minutes',false) AS consent_current
    FROM organisation.school_registration_requests WHERE id=$1 FOR UPDATE`, [id]);
  if (!result.rows[0]) throw new AdminError("REGISTRATION_UNAVAILABLE", 404);
  return result.rows[0];
}

async function activationAudit(db: PoolClient, actor: string, id: string, action: string, metadata: object = {}) {
  await db.query(`INSERT INTO audit.events(actor_person_id,action,resource_type,resource_id,decision,reason,metadata)
    VALUES ($1,$2,'SCHOOL_REGISTRATION',$3,'ALLOW','synthetic_activation_rehearsal',$4::jsonb)`,
  [actor, action, id, JSON.stringify(metadata)]);
}

async function requireActiveRecipient(db:PoolClient, actor:string, credentialId:string|null, accountId:string|null) {
  const active=await db.query(`SELECT ci.id FROM identity.credential_identities ci
    JOIN identity.accounts a ON a.id=ci.account_id JOIN identity.persons p ON p.id=a.person_id
    WHERE ci.id=$1 AND a.id=$2 AND p.id=$3 AND p.status='ACTIVE' AND a.status='ACTIVE'
    FOR SHARE OF ci,a,p`,[credentialId,accountId,actor]);
  if (!active.rowCount) throw new AdminError("VERIFIED_PRINCIPAL_REQUIRED",403);
}

/** The recipient binding comes only from signed-in recipient verification. */
export async function confirmSchoolPrincipal(pool: Pool, actor: string, id: string, verified: VerifiedRecipientBinding, payload: unknown) {
  requireEnabled(id);
  const input = consentInput.parse(payload);
  return transaction(pool, async db => {
    await requireRehearsalDatabase(db);
    const row = await lockRequest(db, id);
    if (row.requester_person_id !== actor || row.applicant_role !== "PRINCIPAL" ||
        row.principal_email !== verified.email) throw new AdminError("VERIFIED_PRINCIPAL_REQUIRED", 403);
    if (row.status !== "IN_REVIEW" || row.revision !== input.revision) {
      throw new AdminError("REGISTRATION_CHANGED_OR_UNAVAILABLE", 409);
    }
    await requireActiveRecipient(db,actor,verified.credentialId,verified.accountId);
    if (!row.consent_current || row.principal_confirmed_credential_id !== verified.credentialId ||
        row.principal_confirmed_account_id !== verified.accountId) {
      const result = await db.query(`UPDATE organisation.school_registration_requests
         SET principal_confirmed_at=clock_timestamp(), principal_confirmed_revision=revision,
             principal_confirmed_credential_id=$2,principal_confirmed_account_id=$3
         WHERE id=$1 RETURNING id`, [id,verified.credentialId,verified.accountId]);
      if (!result.rowCount) throw new AdminError("REGISTRATION_CHANGED_OR_UNAVAILABLE", 409);
      await activationAudit(db, actor, id, "school.registration.confirm_principal");
    }
    return {confirmed: true as const, grantsAuthority: false as const};
  });
}

export async function activateSchoolRegistration(pool: Pool, actor: string, id: string, payload: unknown) {
  requireEnabled(id);
  const input = activateInput.parse(payload);
  return transaction(pool, async db => {
    await requireRehearsalDatabase(db);
    await assertFounder(db, actor);
    const row = await lockRequest(db, id);
    if (row.requester_person_id === actor) throw new AdminError("INDEPENDENT_REVIEW_REQUIRED", 403);
    if (row.status === "ACTIVATED" && row.activated_school_id && row.revision === input.revision + 1) {
      return {schoolId: row.activated_school_id, status: "ACTIVATED" as const};
    }
    if (row.status !== "IN_REVIEW" || row.revision !== input.revision) {
      throw new AdminError("REGISTRATION_CHANGED_OR_UNAVAILABLE", 409);
    }
    if (row.applicant_role !== "PRINCIPAL" || !row.consent_current) {
      throw new AdminError("PRINCIPAL_CONFIRMATION_REQUIRED", 409);
    }
    const normName = row.school_name.trim().toLowerCase();
    const keys = [`school-activation:name:${normName}`, ...(row.emis ? [`school-activation:emis:${row.emis}`] : [])].sort();
    for (const key of keys) await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
    const duplicates = await db.query(`SELECT 1 FROM organisation.organisations o
      LEFT JOIN organisation.school_profiles p ON p.school_id=o.id WHERE o.organisation_type='SCHOOL'
      AND (lower(btrim(o.display_name))=$1 OR ($2<>'' AND lower(btrim(p.emis_number))=$2)) LIMIT 1`, [normName,row.emis]);
    if (duplicates.rowCount) throw new AdminError("EXISTING_SCHOOL_MATCH", 409);
    await requireActiveRecipient(db,row.requester_person_id,row.principal_confirmed_credential_id,row.principal_confirmed_account_id);
    const role = await db.query<{id:string}>("SELECT id FROM access.roles WHERE code='PRINCIPAL'", []);
    if (role.rowCount !== 1) throw new AdminError("SCHOOL_ACTIVATION_UNAVAILABLE", 503);
    const created = await db.query<{id:string}>(`INSERT INTO organisation.organisations (organisation_type,display_name)
      VALUES('SCHOOL',$1) RETURNING id`, [row.school_name]);
    const schoolId = created.rows[0].id;
    await db.query("INSERT INTO organisation.school_profiles(school_id,emis_number) VALUES($1,$2)", [schoolId,row.emis]);
    await db.query(`INSERT INTO organisation.memberships(person_id,organisation_id,membership_type)
      VALUES($1,$2,'STAFF')`, [row.requester_person_id,schoolId]);
    await db.query("INSERT INTO access.role_assignments(person_id,role_id,organisation_id) VALUES($1,$2,$3)",
      [row.requester_person_id,role.rows[0].id,schoolId]);
    const updated = await db.query(`UPDATE organisation.school_registration_requests SET status='ACTIVATED',
      revision=revision+1,updated_at=clock_timestamp(),review_message='',activated_school_id=$2 WHERE id=$1 RETURNING id`, [id,schoolId]);
    if (!updated.rowCount) throw new AdminError("REGISTRATION_CHANGED_OR_UNAVAILABLE", 409);
    await activationAudit(db,actor,id,"school.registration.activate",{schoolId,verificationRef:input.verificationRef});
    return {schoolId,status:"ACTIVATED" as const};
  });
}
