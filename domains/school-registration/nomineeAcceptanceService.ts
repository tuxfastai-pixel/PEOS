import {z} from 'zod';
import type {Pool} from 'pg';
import {AdminError,transaction} from '../school-admin/service';
import {verifiedRecipient,recipientConfiguration} from '../school-admin/recipient';
import {nomineeAcceptanceEligible} from './nomineeAcceptancePolicy';

const inputSchema=z.object({registrationId:z.string().uuid(),revision:z.number().int().positive()}).strict();
interface VerifiedNomineeContext {
 personId:string; email:string; confirmed:boolean; nonAnonymous:boolean;
}
// Internal only. Context must be obtained from fresh server-side identity verification,
// never request JSON. No public endpoint or authority grant is implemented here.
async function recordNomineeAcceptance(pool:Pool,actor:string,identity:VerifiedNomineeContext,value:unknown){
 const input=inputSchema.parse(value);
 return transaction(pool,async db=>{
  const r=await db.query('SELECT status,revision,principal_email FROM organisation.school_registration_requests WHERE id=$1 FOR UPDATE',[input.registrationId]);
  const request=r.rows[0];
  if(!request)throw new AdminError('REGISTRATION_CHANGED_OR_UNAVAILABLE',409);
  const person=await db.query("SELECT id FROM identity.persons WHERE id=$1 AND status='ACTIVE' FOR SHARE",[actor]);
  const verified=await db.query(`SELECT nominee_person_id FROM organisation.school_provisioning_verifications
   WHERE registration_id=$1 AND registration_revision=$2 AND nominee_person_id=$3
   AND verification_kind IN ('SCHOOL_IDENTITY','PRINCIPAL_MANDATE')
   GROUP BY nominee_person_id HAVING count(DISTINCT verification_kind)=2`,[input.registrationId,input.revision,actor]);
  if(!verified.rowCount||!nomineeAcceptanceEligible({actorId:actor,nomineeId:verified.rows[0].nominee_person_id,verifiedPersonId:identity.personId,verifiedEmail:identity.email,nominatedEmail:request.principal_email,confirmed:identity.confirmed,nonAnonymous:identity.nonAnonymous,active:!!person.rowCount,expectedRevision:input.revision,currentRevision:request.revision,status:request.status}))throw new AdminError('NOMINEE_ACCEPTANCE_DENIED',403);
  const saved=await db.query(`INSERT INTO organisation.school_nominee_acceptances(registration_id,registration_revision,nominee_person_id)
   VALUES($1,$2,$3) ON CONFLICT(registration_id,registration_revision,nominee_person_id) DO NOTHING RETURNING id`,[input.registrationId,input.revision,actor]);
  if(saved.rowCount)await db.query(`INSERT INTO audit.events(actor_person_id,action,resource_type,resource_id,decision,reason)
   VALUES($1,'school.registration.nominee.accept','SCHOOL_REGISTRATION',$2,'ALLOW','nominee_acceptance_only')`,[actor,input.registrationId]);
  return {accepted:true as const,grantsAuthority:false as const};
 });
}

// actor must come from the authenticated PEOS session, not request JSON.
// No route is registered until migration and revocation review is complete.
export async function acceptNomination(pool:Pool,actor:string,externalToken:string,value:unknown){
 const input=inputSchema.parse(value);
 const email=await verifiedRecipient(pool,actor,externalToken,recipientConfiguration());
 return recordNomineeAcceptance(pool,actor,{personId:actor,email,confirmed:true,nonAnonymous:true},input);
}
