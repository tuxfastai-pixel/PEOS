import type {PoolClient} from 'pg';
import {hashBearerToken} from '../../platform/session/service';
import {AdminError} from '../school-admin/service';
import {assertFounder} from '../founder/service';
// Call inside the same transaction as the sensitive operation.
// External provider session binding and fresh MFA are separate required gates.
export async function lockFounderSession(db:PoolClient,actor:string,bearer:string){
 if(!bearer.trim())throw new AdminError('FOUNDER_SESSION_REQUIRED',401);
 await assertFounder(db,actor);
 const result=await db.query<{id:string}>(`SELECT s.id FROM session.sessions s
 JOIN identity.accounts a ON a.id=s.account_id
 JOIN identity.persons p ON p.id=a.person_id
 WHERE s.token_hash=$1 AND p.id=$2 AND s.revoked_at IS NULL
 AND s.expires_at>clock_timestamp() AND a.status='ACTIVE' AND p.status='ACTIVE'
 FOR SHARE OF s,a,p`,[hashBearerToken(bearer),actor]);
 if(result.rowCount!==1)throw new AdminError('FOUNDER_SESSION_REQUIRED',401);
 return {sessionHash:hashBearerToken(result.rows[0].id)};
}
