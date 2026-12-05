import {provisioningEligible,type ProvisioningFacts} from './provisioningPolicy';
export interface ProvisioningTransaction {
 // Implementations must lock current records and derive facts from trusted storage.
 lockAndRead(registrationId:string,actorId:string):Promise<ProvisioningFacts>;
 consumeAuthorization():Promise<void>;
 createSchool():Promise<string>;
 createPrincipalMembership(schoolId:string,nomineeId:string):Promise<void>;
 assignPrincipalRole(schoolId:string,nomineeId:string):Promise<void>;
 recordOutcome(registrationId:string,schoolId:string):Promise<void>;
 audit(registrationId:string,schoolId:string,actorId:string):Promise<void>;
}
export interface ProvisioningStore {
 // All operations must share one transaction, rolling back on any exception.
 transaction<T>(work:(tx:ProvisioningTransaction)=>Promise<T>):Promise<T>;
}
// Internal orchestration only. No concrete store or route is registered.
export async function provisionSchool(store:ProvisioningStore,registrationId:string,actorId:string,revision:number){
 if(!registrationId.trim()||!actorId.trim()||!Number.isSafeInteger(revision)||revision<1)throw Error('PROVISIONING_DENIED');
 return store.transaction(async tx=>{
  const facts=await tx.lockAndRead(registrationId,actorId);
  if(facts.actorId!==actorId||facts.expectedRevision!==revision||!provisioningEligible(facts))throw Error('PROVISIONING_DENIED');
  await tx.consumeAuthorization();
  const schoolId=await tx.createSchool();
  if(!schoolId.trim())throw Error('PROVISIONING_FAILED');
  await tx.createPrincipalMembership(schoolId,facts.nomineeId);
  await tx.assignPrincipalRole(schoolId,facts.nomineeId);
  await tx.recordOutcome(registrationId,schoolId);
  await tx.audit(registrationId,schoolId,actorId);
  return {schoolId};
 });
}
