// Pure policy; never deserialize these facts from client input.
// Provider verification and one-time consumption are separate required controls.
export interface FounderStepUpFacts {
 actorId:string; authenticatedPersonId:string; sessionId:string; verifiedSessionId:string;
 registrationId:string; verifiedRegistrationId:string; revision:number; verifiedRevision:number;
 operation:string; founderCurrent:boolean; sessionCurrent:boolean; assuranceVerified:boolean;
 issuedAtMs:number; expiresAtMs:number; nowMs:number; consumed:boolean;
}
export function founderStepUpEligible(f:FounderStepUpFacts):boolean {
 return [f.actorId,f.sessionId,f.registrationId].every(v=>typeof v==='string'&&v.trim().length>0)
 &&f.actorId===f.authenticatedPersonId&&f.sessionId===f.verifiedSessionId
 &&f.registrationId===f.verifiedRegistrationId&&Number.isSafeInteger(f.revision)&&f.revision>0&&f.revision===f.verifiedRevision
 &&f.operation==='SCHOOL_PROVISION'&&f.founderCurrent===true&&f.sessionCurrent===true&&f.assuranceVerified===true&&f.consumed===false
 &&[f.issuedAtMs,f.expiresAtMs,f.nowMs].every(Number.isSafeInteger)
 &&f.issuedAtMs<=f.nowMs&&f.nowMs<f.expiresAtMs&&f.expiresAtMs-f.issuedAtMs<=300000;
}
