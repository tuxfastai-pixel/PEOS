import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {lockFounderSession} from '../../domains/school-registration/founderSession';
import {hashBearerToken} from '../../platform/session/service';
function fixture(active:boolean){
 const calls:{sql:string;args:unknown[]}[]=[];
 const db={async query(sql:string,args:unknown[]){calls.push({sql,args});return sql.includes('session.sessions')?{rowCount:active?1:0,rows:active?[{id:'session-id'}]:[]}:{rowCount:1,rows:[{id:'founder'}]};}} as unknown as PoolClient;
 return {db,calls};
}
test('binds authorization to current founder session without storing bearer',async()=>{
 const {db,calls}=fixture(true);
 assert.deepEqual(await lockFounderSession(db,'founder','secret'),{sessionHash:hashBearerToken('session-id')});
 assert.deepEqual(calls[1].args,[hashBearerToken('secret'),'founder']);
 assert.match(calls[1].sql,/revoked_at IS NULL/);
 assert.match(calls[1].sql,/FOR SHARE OF s,a,p/);
});
test('denies missing active session',async()=>{const {db}=fixture(false);await assert.rejects(lockFounderSession(db,'founder','secret'),/FOUNDER_SESSION_REQUIRED/);});
test('denies empty bearer before querying',async()=>{const {db,calls}=fixture(true);await assert.rejects(lockFounderSession(db,'founder',' '),/FOUNDER_SESSION_REQUIRED/);assert.equal(calls.length,0);});
