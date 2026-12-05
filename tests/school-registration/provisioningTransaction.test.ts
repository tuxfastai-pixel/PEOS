import {test} from 'node:test';
import assert from 'node:assert/strict';
import {provisionSchool,type ProvisioningStore,type ProvisioningTransaction} from '../../domains/school-registration/provisioningTransaction';
import type {ProvisioningFacts} from '../../domains/school-registration/provisioningPolicy';
const facts:ProvisioningFacts={actorId:'founder',requesterId:'applicant',nomineeId:'principal',founderCurrent:true,stepUpVerified:true,schoolIdentityVerified:true,principalMandateVerified:true,nomineeAccepted:true,nomineeActive:true,duplicateResolved:true,evidenceReference:'synthetic',expectedRevision:2,currentRevision:2,status:'IN_REVIEW'};
function fixture(patch:Partial<ProvisioningFacts>={},fail=''){
 const committed:string[]=[];
 const store:ProvisioningStore={async transaction(work){
  const staged:string[]=[];
  const step=(name:string)=>{staged.push(name);if(name===fail)throw Error('synthetic failure');};
  const tx:ProvisioningTransaction={
   async lockAndRead(){step('lock');return {...facts,...patch};},
   async consumeAuthorization(){step('consume');},
   async createSchool(){step('school');return 'school';},
   async createPrincipalMembership(s,n){assert.equal(s,'school');assert.equal(n,'principal');step('membership');},
   async assignPrincipalRole(s,n){assert.equal(s,'school');assert.equal(n,'principal');step('role');},
   async recordOutcome(){step('outcome');},async audit(){step('audit');}
  };
  const result=await work(tx);committed.push(...staged);return result;
 }};
 return {store,committed};
}
test('all provisioning operations ordered within transaction',async()=>{const f=fixture();assert.deepEqual(await provisionSchool(f.store,'registration','founder',2),{schoolId:'school'});assert.deepEqual(f.committed,['lock','consume','school','membership','role','outcome','audit']);});
for(const [name,patch] of Object.entries({revoked:{founderCurrent:false},stale:{currentRevision:3},duplicate:{duplicateResolved:false},unaccepted:{nomineeAccepted:false},wrongActor:{actorId:'other'}}))test('deny '+name,async()=>{const f=fixture(patch);await assert.rejects(provisionSchool(f.store,'registration','founder',2),/PROVISIONING_DENIED/);assert.deepEqual(f.committed,[]);});
for(const step of ['consume','school','membership','role','outcome','audit'])test('simulated rollback at '+step,async()=>{const f=fixture({},step);await assert.rejects(provisionSchool(f.store,'registration','founder',2),/synthetic failure/);assert.deepEqual(f.committed,[]);});
