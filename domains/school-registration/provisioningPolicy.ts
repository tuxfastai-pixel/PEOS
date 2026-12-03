// Pure acceptance gate. Inputs must eventually be derived from trusted server records.
// This module grants no roles and performs no database writes.
export interface ProvisioningFacts {
 actorId:string; requesterId:string; nomineeId:string;
 founderCurrent:boolean; stepUpVerified:boolean; schoolIdentityVerified:boolean;
 principalMandateVerified:boolean; nomineeAccepted:boolean; nomineeActive:boolean;
 duplicateResolved:boolean; evidenceReference:string;
 expectedRevision:number; currentRevision:number; status:string;
}
export function provisioningEligible(f:ProvisioningFacts):boolean {
 return [f.actorId,f.requesterId,f.nomineeId,f.evidenceReference].every(v=>typeof v==="string"&&v.trim().length>0)
 && f.actorId!==f.requesterId && f.actorId!==f.nomineeId
 && f.founderCurrent===true && f.stepUpVerified===true && f.schoolIdentityVerified===true
 && f.principalMandateVerified===true && f.nomineeAccepted===true && f.nomineeActive===true
 && f.duplicateResolved===true && f.status==="IN_REVIEW"
 && Number.isSafeInteger(f.currentRevision)&&f.currentRevision>0&&f.expectedRevision===f.currentRevision;
}
