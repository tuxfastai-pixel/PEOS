// Call only with claims returned by cryptographic JWT verification.
// Token assurance alone does not establish live session validity or operation consent.
export function readStepUpClaims(payload:Record<string,unknown>,nowSeconds:number){
 const session=payload.session_id;
 const methods=payload.amr;
 if(payload.aal!=='aal2'||payload.role!=='authenticated'||payload.is_anonymous!==false||
 typeof session!=='string'||!session.trim()||!Array.isArray(methods)||!Number.isSafeInteger(nowSeconds))throw Error('STEP_UP_REQUIRED');
 const recent=methods.some((entry:unknown)=>{
 if(!entry||typeof entry!=='object')return false;
 const m=entry as Record<string,unknown>;
 return m.method==='totp'&&typeof m.timestamp==='number'&&Number.isSafeInteger(m.timestamp)&&m.timestamp<=nowSeconds&&nowSeconds-m.timestamp<300;
 });
 if(!recent)throw Error('FRESH_STEP_UP_REQUIRED');
 return {sessionId:session};
}
