import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { activateSchoolRegistration, confirmSchoolPrincipal } from "../../domains/school-registration/activation";
import { listMyRegistrations } from "../../domains/school-registration/service";
import { listAdminSchools } from "../../domains/school-admin/service";

test("synthetic activation is independent, atomic, visible and idempotent", {
  skip: !process.env.CI || process.env.NODE_ENV!=="test" || !process.env.DATABASE_URL ||
    new URL(process.env.DATABASE_URL).pathname!=="/peos_test",
},async () => {
  const pool = new Pool({connectionString:process.env.DATABASE_URL});
  const [owner,founder,outsider,id,duplicateSchool] = Array.from({length:5},()=>randomUUID());
  const email="nominee-activation@example.test";
  const credentialId=randomUUID();
  let accountId:string|undefined;
  const schoolName=`CI activation ${id}`;
  const activate={revision:1,authorityVerified:true,verificationRef:"TEST-ABC123"};
  const consent={revision:1,confirmed:true};
  const settings={VERCEL_ENV:"preview",PEOS_SCHOOL_ACTIVATION_REHEARSAL:"true",PEOS_SCHOOL_ACTIVATION_REQUEST_ID:id};
  const previous=Object.fromEntries(Object.keys(settings).map(key=>[key,process.env[key]]));
  let schoolId:string|undefined;
  try {
    for (const person of [owner,founder,outsider]) {
      await pool.query("INSERT INTO identity.persons(id) VALUES($1)",[person]);
      const account=await pool.query<{id:string}>("INSERT INTO identity.accounts(person_id) VALUES($1) RETURNING id",[person]);
      if(person===owner) accountId=account.rows[0].id;
    }
    await pool.query("INSERT INTO access.roles(code,name) VALUES('SPACECASE_FOUNDER','Founder') ON CONFLICT(code) DO NOTHING");
    await pool.query(`INSERT INTO access.role_assignments(person_id,role_id)
      SELECT person, id FROM access.roles CROSS JOIN unnest($1::uuid[]) person WHERE code='SPACECASE_FOUNDER'`,[[owner,founder]]);
    await pool.query(`INSERT INTO organisation.school_registration_requests
      (id,requester_person_id,submission_key,school_name,applicant_role,principal_email,proposed_profile,status)
      VALUES($1,$2,$3,$4,'PRINCIPAL',$5,'{}','IN_REVIEW')`,[id,owner,randomUUID(),schoolName,email]);
    assert.ok(accountId);
    const verified={email,credentialId,accountId};
    const bind=()=>pool.query("INSERT INTO identity.credential_identities(id,account_id,provider,provider_subject) VALUES($1,$2,$3,$4)",[credentialId,accountId,"https://identity.example.test",credentialId]);
    await bind();
    Object.assign(process.env,settings);
    await assert.rejects(activateSchoolRegistration(pool,founder,id,activate),/PRINCIPAL_CONFIRMATION_REQUIRED/);
    await assert.rejects(confirmSchoolPrincipal(pool,outsider,id,verified,consent),/VERIFIED_PRINCIPAL_REQUIRED/);
    await assert.rejects(confirmSchoolPrincipal(pool,owner,id,{...verified,email:"wrong@example.test"},consent),/VERIFIED_PRINCIPAL_REQUIRED/);
    assert.deepEqual(await confirmSchoolPrincipal(pool,owner,id,verified,consent),{confirmed:true,grantsAuthority:false});
    await confirmSchoolPrincipal(pool,owner,id,verified,consent);
    assert.equal((await listAdminSchools(pool,owner)).some(s=>s.displayName===schoolName),false);
    await assert.rejects(activateSchoolRegistration(pool,owner,id,activate),/INDEPENDENT_REVIEW_REQUIRED/);
    await assert.rejects(activateSchoolRegistration(pool,outsider,id,activate),/FOUNDER_REQUIRED/);
    await assert.rejects(activateSchoolRegistration(pool,founder,id,{...activate,revision:2}),/REGISTRATION_CHANGED_OR_UNAVAILABLE/);
    await pool.query("DELETE FROM identity.credential_identities WHERE id=$1",[credentialId]);
    await assert.rejects(activateSchoolRegistration(pool,founder,id,activate),/VERIFIED_PRINCIPAL_REQUIRED/);
    assert.equal((await listMyRegistrations(pool,owner,0)).requests[0].principalConfirmed,false);
    assert.equal((await listAdminSchools(pool,owner)).some(s=>s.displayName===schoolName),false);
    assert.equal((await pool.query("SELECT 1 FROM audit.events WHERE resource_id::text=$1 AND action='school.registration.activate'",[id])).rowCount,0);
    // Restore the same synthetic credential so the remaining positive path is unchanged.
    await bind();
    await pool.query("INSERT INTO organisation.organisations(id,organisation_type,display_name) VALUES($1,'SCHOOL',$2)",[duplicateSchool,schoolName.toUpperCase()]);
    await assert.rejects(activateSchoolRegistration(pool,founder,id,activate),/EXISTING_SCHOOL_MATCH/);
    await pool.query("DELETE FROM organisation.organisations WHERE id=$1",[duplicateSchool]);
    const [first,retry]=await Promise.all([activateSchoolRegistration(pool,founder,id,activate),activateSchoolRegistration(pool,founder,id,activate)]);
    schoolId=first.schoolId;
    assert.deepEqual(first,retry);
    const applicant=await listMyRegistrations(pool,owner,0);
    assert.equal(applicant.requests[0].status,"ACTIVATED");
    assert.equal(applicant.requests[0].activatedSchoolId,schoolId);
    assert.ok((await listAdminSchools(pool,owner)).some(s=>s.id===schoolId&&s.principal));
    assert.equal((await listAdminSchools(pool,outsider)).some(s=>s.id===schoolId),false);
    const audit=await pool.query(`SELECT action FROM audit.events WHERE resource_id::text=$1 AND
      action IN ('school.registration.confirm_principal','school.registration.activate') ORDER BY action`,[id]);
    assert.deepEqual(audit.rows.map(r=>r.action),["school.registration.activate","school.registration.confirm_principal"]);
  } finally {
    for(const [k,value] of Object.entries(previous)) if(value===undefined)delete process.env[k];else process.env[k]=value;
    const stored=await pool.query<{activated_school_id:string|null}>("SELECT activated_school_id FROM organisation.school_registration_requests WHERE id=$1",[id]);
    schoolId ??= stored.rows[0]?.activated_school_id??undefined;
    await pool.query("DELETE FROM audit.events WHERE actor_person_id=ANY($1::uuid[])",[[owner,founder,outsider]]);
    await pool.query("DELETE FROM organisation.school_registration_requests WHERE id=$1",[id]);
    await pool.query("DELETE FROM organisation.school_profiles WHERE school_id=$1",[schoolId??null]);
    await pool.query("DELETE FROM organisation.memberships WHERE person_id=ANY($1::uuid[])",[[owner,founder,outsider]]);
    await pool.query("DELETE FROM access.role_assignments WHERE person_id=ANY($1::uuid[])",[[owner,founder,outsider]]);
    await pool.query("DELETE FROM organisation.organisations WHERE id=ANY($1::uuid[])",[[duplicateSchool,...(schoolId?[schoolId]:[])]]);
    await pool.query("DELETE FROM identity.credential_identities WHERE id=$1",[credentialId]);
    await pool.query("DELETE FROM identity.accounts WHERE person_id=ANY($1::uuid[])",[[owner,founder,outsider]]);
    await pool.query("DELETE FROM identity.persons WHERE id=ANY($1::uuid[])",[[owner,founder,outsider]]);
    await pool.end();
  }
});
