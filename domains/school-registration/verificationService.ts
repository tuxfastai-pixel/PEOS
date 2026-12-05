import {z} from 'zod';
import type {Pool} from 'pg';
import {AdminError,transaction} from '../school-admin/service';
import {assertFounder} from '../founder/service';

const verificationInput=z.object({
 registrationId:z.string().uuid(),revision:z.number().int().positive(),
 nomineeId:z.string().uuid(),kind:z.enum(['SCHOOL_IDENTITY','PRINCIPAL_MANDATE']),
 evidenceReference:z.string().trim().min(1).max(200)
}).strict();

// Internal only. No route exposes this function. Evidence must be independently
// checked by the caller under the future reviewed verification workflow.
// Recording an attestation never grants authority or confirms nominee acceptance.
export async function recordVerification(pool:Pool,actor:string,value:unknown){
 const input=verificationInput.parse(value);
 return transaction(pool,async db=>{
  await assertFounder(db,actor);
  const result=await db.query('SELECT requester_person_id,status,revision FROM organisation.school_registration_requests WHERE id=$1 FOR UPDATE',[input.registrationId]);
  const request=result.rows[0];
  if(!request||request.status!=='IN_REVIEW'||request.revision!==input.revision)throw new AdminError('REGISTRATION_CHANGED_OR_UNAVAILABLE',409);
  if(actor===request.requester_person_id||actor===input.nomineeId)throw new AdminError('INDEPENDENT_REVIEW_REQUIRED');
  const nominee=await db.query("SELECT id FROM identity.persons WHERE id=$1 AND status='ACTIVE' FOR SHARE",[input.nomineeId]);
  if(!nominee.rowCount)throw new AdminError('ACTIVE_PERSON_REQUIRED');
  const saved=await db.query(`INSERT INTO organisation.school_provisioning_verifications
   (registration_id,registration_revision,nominee_person_id,reviewer_person_id,verification_kind,evidence_reference)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(registration_id,registration_revision,nominee_person_id,verification_kind) DO NOTHING RETURNING id`,
   [input.registrationId,input.revision,input.nomineeId,actor,input.kind,input.evidenceReference]);
  if(!saved.rowCount)throw new AdminError('VERIFICATION_ALREADY_RECORDED',409);
  await db.query(`INSERT INTO audit.events(actor_person_id,action,resource_type,resource_id,decision,reason)
   VALUES($1,'school.registration.verification.record','SCHOOL_REGISTRATION',$2,'ALLOW','independent_attestation_only')`,[actor,input.registrationId]);
  return {id:saved.rows[0].id,grantsAuthority:false as const};
 });
}
