import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nomineeAcceptanceEligible,type NomineeAcceptanceFacts} from '../../domains/school-registration/nomineeAcceptancePolicy';
const facts:NomineeAcceptanceFacts={actorId:'principal',nomineeId:'principal',verifiedPersonId:'principal',verifiedEmail:'principal@example.invalid',nominatedEmail:'Principal@example.invalid',confirmed:true,nonAnonymous:true,active:true,expectedRevision:2,currentRevision:2,status:'IN_REVIEW'};
test('matching verified nominee may accept',()=>assert.equal(nomineeAcceptanceEligible(facts),true));
for(const [name,patch] of Object.entries({wrongActor:{actorId:'founder'},wrongNominee:{nomineeId:'other'},wrongVerifiedPerson:{verifiedPersonId:'other'},wrongEmail:{verifiedEmail:'other@example.invalid'},unconfirmed:{confirmed:false},anonymous:{nonAnonymous:false},inactive:{active:false},stale:{expectedRevision:1},withdrawn:{status:'WITHDRAWN'},emptyEmail:{verifiedEmail:'',nominatedEmail:''}}))test('deny '+name,()=>assert.equal(nomineeAcceptanceEligible({...facts,...patch}),false));
