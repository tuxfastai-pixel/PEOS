import type {PoolClient} from 'pg';
import {AdminError} from '../school-admin/service';
// Internal preflight. Locks serialize organisation/profile writes during this transaction.
// A verified identifier is required; name collisions require manual resolution.
// This is not a global uniqueness constraint and does not validate EMIS authenticity.
export async function assertNoSchoolDuplicate(db:PoolClient,schoolName:string,verifiedEmis:string){
 const name=schoolName.trim();
 const emis=verifiedEmis.trim();
 if(!name||!emis)throw new AdminError('VERIFIED_SCHOOL_IDENTIFIER_REQUIRED',409);
 await db.query('LOCK TABLE organisation.organisations, organisation.school_profiles IN SHARE ROW EXCLUSIVE MODE');
 const result=await db.query(`SELECT o.id FROM organisation.organisations o
 LEFT JOIN organisation.school_profiles p ON p.school_id=o.id
 WHERE o.organisation_type='SCHOOL' AND
 (lower(btrim(o.display_name))=lower(btrim($1)) OR lower(btrim(p.emis_number))=lower(btrim($2)))
 LIMIT 1`,[name,emis]);
 if(result.rowCount)throw new AdminError('POSSIBLE_DUPLICATE_SCHOOL',409);
}
