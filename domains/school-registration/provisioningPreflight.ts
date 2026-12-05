import type {PoolClient} from 'pg';
import {AdminError} from '../school-admin/service';
import {assertFounder} from '../founder/service';
// Internal preflight only. Does not authorize provisioning or perform writes.
export async function lockProvisioningPreflight(db:PoolClient,actor:string,registrationId:string,revision:number,nomineeId:string){
 await assertFounder(db,actor);
 const r=await db.query('SELECT requester_person_id,status,revision,school_name FROM organisation.school_registration_requests WHERE id=$1 FOR UPDATE',[registrationId]);
 const request=r.rows[0];
 if(!request||request.status!=='IN_REVIEW'||request.revision!==revision)throw new AdminError('REGISTRATION_CHANGED_OR_UNAVAILABLE',409);
 if(actor===request.requester_person_id||actor===nomineeId)throw new AdminError('INDEPENDENT_REVIEW_REQUIRED',403);
 const outcome=await db.query('SELECT school_id FROM organisation.school_provisioning_outcomes WHERE registration_id=$1',[registrationId]);
 if(outcome.rowCount)throw new AdminError('REGISTRATION_ALREADY_PROVISIONED',409);
 const nominee=await db.query("SELECT id FROM identity.persons WHERE id=$1 AND status='ACTIVE' FOR SHARE",[nomineeId]);
 if(!nominee.rowCount)throw new AdminError('ACTIVE_PERSON_REQUIRED',403);
 const attestations=await db.query(`SELECT verification_kind,reviewer_person_id FROM organisation.school_provisioning_verifications
 WHERE registration_id=$1 AND registration_revision=$2 AND nominee_person_id=$3 FOR SHARE`,[registrationId,revision,nomineeId]);
 const independent=attestations.rows.filter(v=>v.reviewer_person_id!==nomineeId&&v.reviewer_person_id!==request.requester_person_id);
 if(!['SCHOOL_IDENTITY','PRINCIPAL_MANDATE'].every(kind=>independent.some(v=>v.verification_kind===kind)))throw new AdminError('VERIFICATION_REQUIRED',409);
 const accepted=await db.query('SELECT id FROM organisation.school_nominee_acceptances WHERE registration_id=$1 AND registration_revision=$2 AND nominee_person_id=$3 FOR SHARE',[registrationId,revision,nomineeId]);
 if(!accepted.rowCount)throw new AdminError('NOMINEE_ACCEPTANCE_REQUIRED',409);
 // No success flag granting authority: live session, revocation, canonical duplicate
 // resolution and authorization consumption must still be enforced.
 return {schoolName:request.school_name,nomineeId,revision,grantsAuthority:false as const};
}
