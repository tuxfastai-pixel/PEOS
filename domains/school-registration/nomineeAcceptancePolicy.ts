// Pure policy only: all identity and email facts must come from verified server context.
export interface NomineeAcceptanceFacts {
 actorId:string; nomineeId:string; verifiedPersonId:string;
 verifiedEmail:string; nominatedEmail:string;
 confirmed:boolean; nonAnonymous:boolean; active:boolean;
 expectedRevision:number; currentRevision:number; status:string;
}
export function nomineeAcceptanceEligible(f:NomineeAcceptanceFacts):boolean {
 return typeof f.actorId==='string'&&f.actorId.trim().length>0
 &&f.actorId===f.nomineeId&&f.actorId===f.verifiedPersonId
 &&typeof f.verifiedEmail==='string'&&typeof f.nominatedEmail==='string'
 &&f.verifiedEmail.trim().length>0
 &&f.verifiedEmail.trim().toLowerCase()===f.nominatedEmail.trim().toLowerCase()
 &&f.confirmed===true&&f.nonAnonymous===true&&f.active===true
 &&Number.isSafeInteger(f.currentRevision)&&f.currentRevision>0
 &&f.expectedRevision===f.currentRevision&&f.status==='IN_REVIEW';
}
