import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStepUpClaims} from '../../platform/auth/stepUpClaims';
const claims={aal:'aal2',role:'authenticated',is_anonymous:false,session_id:'session',amr:[{method:'totp',timestamp:900}]};
test('fresh TOTP assurance accepted',()=>assert.deepEqual(readStepUpClaims(claims,1000),{sessionId:'session'}));
for(const [name,patch] of Object.entries({ordinary:{aal:'aal1'},anonymous:{is_anonymous:true},missingSession:{session_id:''},stale:{amr:[{method:'totp',timestamp:700}]},future:{amr:[{method:'totp',timestamp:1001}]},passwordOnly:{amr:[{method:'password',timestamp:999}]},missingMethods:{amr:undefined},wrongRole:{role:'anon'}}))test('reject '+name,()=>assert.throws(()=>readStepUpClaims({...claims,...patch},1000),/STEP_UP_REQUIRED/));
