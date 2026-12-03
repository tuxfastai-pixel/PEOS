import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {AdminError,transaction} from '../school-admin/service';
import {lockProvisioningPreflight} from './provisioningPreflight';
import {assertNoSchoolDuplicate} from './duplicateSchoolCheck';
import {consumeProvisioningAuthorization,insertSchoolAndPrincipal,recordProvisioningOutcome} from './provisioningWrites';
const inputSchema=z.object({registrationId:z.string().uuid(),revision:z.number().int().positive(),nomineeId:z.string().uuid(),authorizationId:z.string().uuid()}).strict();
type Input=z.infer<typeof inputSchema>;
// Deliberately fail closed until a reviewed provider-backed implementation can
// establish current session, step-up, evidence authenticity and revocation state.
async function verifiedActivationContext(_db:PoolClient,_actor:string,_input:Input):Promise<{sessionHash:string;verifiedEmis:string}>{
 throw new AdminError('PROVISIONING_SECURITY_INTEGRATION_REQUIRED',503);
}
// No route calls this service. All writes share the existing PEOS transaction.
export async function activateRegisteredSchool(pool:Pool,actor:string,value:unknown){
 const input=inputSchema.parse(value);
 return transaction(pool,async db=>{
  const request=await lockProvisioningPreflight(db,actor,input.registrationId,input.revision,input.nomineeId);
  const verified=await verifiedActivationContext(db,actor,input);
  await assertNoSchoolDuplicate(db,request.schoolName,verified.verifiedEmis);
  await consumeProvisioningAuthorization(db,{id:input.authorizationId,registrationId:input.registrationId,revision:input.revision,actorId:actor,sessionHash:verified.sessionHash});
  const schoolId=await insertSchoolAndPrincipal(db,request.schoolName,input.nomineeId);
  await db.query('INSERT INTO organisation.school_profiles(school_id,emis_number) VALUES($1,$2)',[schoolId,verified.verifiedEmis.trim()]);
  await recordProvisioningOutcome(db,{...input,schoolId,actorId:actor});
  return {schoolId};
 });
}
