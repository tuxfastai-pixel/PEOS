import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {activateRegisteredSchool} from '../../domains/school-registration/provisioningService';
const actor='00000000-0000-4000-8000-000000000001';
const nominee='00000000-0000-4000-8000-000000000002';
const requester='00000000-0000-4000-8000-000000000003';
const input={registrationId:'00000000-0000-4000-8000-000000000004',revision:2,nomineeId:nominee,authorizationId:'00000000-0000-4000-8000-000000000005'};
test('eligible preflight still cannot activate while security integration is disabled',async()=>{
 const queries:string[]=[];let released=false;
 const client={async query(sql:string){
 queries.push(sql);
 if(sql==='BEGIN'||sql==='ROLLBACK')return {rows:[],rowCount:0};
 if(sql.includes('access.role_assignments'))return {rows:[{id:actor}],rowCount:1};
 if(sql.includes('school_registration_requests'))return {rows:[{requester_person_id:requester,status:'IN_REVIEW',revision:2,school_name:'Synthetic school'}],rowCount:1};
 if(sql.includes('school_provisioning_outcomes'))return {rows:[],rowCount:0};
 if(sql.includes('identity.persons'))return {rows:[{id:nominee}],rowCount:1};
 if(sql.includes('school_provisioning_verifications'))return {rows:['SCHOOL_IDENTITY','PRINCIPAL_MANDATE'].map(verification_kind=>({verification_kind,reviewer_person_id:actor})),rowCount:2};
 if(sql.includes('school_nominee_acceptances'))return {rows:[{id:'acceptance'}],rowCount:1};
 throw Error('Unexpected query: '+sql);
 },release(){released=true;}};
 const pool={async connect(){return client;}} as unknown as Pool;
 await assert.rejects(activateRegisteredSchool(pool,actor,input),/PROVISIONING_SECURITY_INTEGRATION_REQUIRED/);
 assert.equal(queries[0],'BEGIN');assert.equal(queries.at(-1),'ROLLBACK');
 assert.equal(queries.some(q=>/^\s*(INSERT|UPDATE|DELETE|COMMIT)\b/i.test(q)),false);
 assert.equal(released,true);
});
test('invalid activation input never opens a transaction',async()=>{
 const pool={async connect(){throw Error('unexpected connection');}} as unknown as Pool;
 await assert.rejects(activateRegisteredSchool(pool,actor,{...input,revision:0}),e=>e instanceof Error&&e.name==='ZodError');
});
