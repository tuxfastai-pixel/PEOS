import type {Pool} from 'pg';
import {z} from 'zod';
import {AdminError,transaction} from '../school-admin/service';
import {lockFounderSession} from './founderSession';
import {lockProvisioningPreflight} from './provisioningPreflight';
const schema=z.object({registrationId:z.string().uuid(),revision:z.number().int().positive(),nomineeId:z.string().uuid()}).strict();
// No public route. Until provider-session linkage and evidence revocation are
// verified, issuance must fail closed. Never accept assurance flags from JSON.
async function requireVerifiedOperationConsent():Promise<void>{
 throw new AdminError('FOUNDER_OPERATION_CONSENT_NOT_CONFIGURED',503);
}
export async function issueProvisioningAuthorization(pool:Pool,actor:string,bearer:string,value:unknown){
 const input=schema.parse(value);
 return transaction(pool,async db=>{
  const {sessionHash}=await lockFounderSession(db,actor,bearer);
  await lockProvisioningPreflight(db,actor,input.registrationId,input.revision,input.nomineeId);
  await requireVerifiedOperationConsent();
  const result=await db.query<{id:string;expires_at:Date}>(`INSERT INTO organisation.school_provisioning_authorizations
  (registration_id,registration_revision,founder_person_id,session_reference_hash,issued_at,expires_at)
  SELECT $1,$2,$3,$4,t,t+interval '5 minutes' FROM (SELECT clock_timestamp() AS t) clock
  RETURNING id,expires_at`,[input.registrationId,input.revision,actor,sessionHash]);
  const authorization=result.rows[0];
  await db.query(`INSERT INTO audit.events(actor_person_id,action,resource_type,resource_id,decision,reason)
  VALUES($1,'school.registration.authorization.issue','SCHOOL_REGISTRATION',$2,'ALLOW','single_use_authorization')`,[actor,input.registrationId]);
  return {authorizationId:authorization.id,expiresAt:authorization.expires_at.toISOString(),grantsAuthority:false as const};
 });
}
