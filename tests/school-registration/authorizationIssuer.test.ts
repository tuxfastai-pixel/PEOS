import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {issueProvisioningAuthorization} from '../../domains/school-registration/authorizationIssuer';
const actor='00000000-0000-4000-8000-000000000001';
const nominee='00000000-0000-4000-8000-000000000002';
const input={registrationId:'00000000-0000-4000-8000-000000000004',revision:2,nomineeId:nominee};
test('eligible founder cannot issue authorization before operation consent integration',async()=>{
 const queries:string[]=[];let released=false;
 const client={async query(sql:string){
 queries.push(sql);
 if(sql==='BEGIN'||sql==='ROLLBACK')return {rows:[],rowCount:0};
 if(sql.includes('session.sessions'))return {rows:[{id:'session'}],rowCount:1};
 if(sql.includes('access.role_assignments'))return {rows:[{id:actor}],rowCount:1};
 if(sql.includes('school_registration_requests'))return {rows:[{requester_person_id:'requester',status:'IN_REVIEW',revision:2,school_name:'Synthetic school'}],rowCount:1};
 if(sql.includes('school_provisioning_outcomes'))return {rows:[],rowCount:0};
 if(sql.includes('identity.persons'))return {rows:[{id:nominee}],rowCount:1};
 if(sql.includes('school_provisioning_verifications'))return {rows:['SCHOOL_IDENTITY','PRINCIPAL_MANDATE'].map(verification_kind=>({verification_kind,reviewer_person_id:actor})),rowCount:2};
 if(sql.includes('school_nominee_acceptances'))return {rows:[{id:'acceptance'}],rowCount:1};
 throw Error('Unexpected query: '+sql);
 },release(){released=true;}};
 const pool={async connect(){return client;}} as unknown as Pool;
 await assert.rejects(issueProvisioningAuthorization(pool,actor,'synthetic-bearer',input),/FOUNDER_OPERATION_CONSENT_NOT_CONFIGURED/);
 assert.equal(queries[0],'BEGIN');assert.equal(queries.at(-1),'ROLLBACK');
 assert.equal(queries.some(q=>/^\s*(INSERT|UPDATE|DELETE|COMMIT)\b/i.test(q)),false);
 assert.equal(released,true);
});
test('rejects browser-supplied assurance flags before database access',async()=>{
 const pool={async connect(){throw Error('unexpected connection');}} as unknown as Pool;
 await assert.rejects(issueProvisioningAuthorization(pool,actor,'synthetic-bearer',{...input,assuranceVerified:true}),e=>e instanceof Error&&e.name==='ZodError');
});
