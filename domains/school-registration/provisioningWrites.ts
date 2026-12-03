import type {PoolClient} from 'pg';
import {AdminError} from '../school-admin/service';
// Internal primitives only. Caller must hold registration and identity locks,
// verify live authority and duplicate resolution, and use one transaction.
export async function consumeProvisioningAuthorization(db:PoolClient,input:{id:string;registrationId:string;revision:number;actorId:string;sessionHash:string}){
 const r=await db.query(`UPDATE organisation.school_provisioning_authorizations
 SET consumed_at=clock_timestamp()
 WHERE id=$1 AND registration_id=$2 AND registration_revision=$3 AND founder_person_id=$4
 AND session_reference_hash=$5 AND consumed_at IS NULL
 AND issued_at<=clock_timestamp() AND expires_at>clock_timestamp() RETURNING id`,
 [input.id,input.registrationId,input.revision,input.actorId,input.sessionHash]);
 if(r.rowCount!==1)throw new AdminError('PROVISIONING_AUTHORIZATION_DENIED',403);
}
export async function insertSchoolAndPrincipal(db:PoolClient,schoolName:string,nomineeId:string){
 const role=await db.query("SELECT id FROM access.roles WHERE code='PRINCIPAL' FOR SHARE");
 if(role.rowCount!==1)throw new AdminError('PRINCIPAL_ROLE_UNAVAILABLE',409);
 const school=await db.query<{id:string}>("INSERT INTO organisation.organisations(organisation_type,display_name) VALUES ('SCHOOL',$1) RETURNING id",[schoolName]);
 const id=school.rows[0].id;
 await db.query("INSERT INTO organisation.memberships(person_id,organisation_id,membership_type) VALUES ($1,$2,'STAFF')",[nomineeId,id]);
 await db.query("INSERT INTO access.role_assignments(person_id,role_id,organisation_id) VALUES ($1,$2,$3)",[nomineeId,role.rows[0].id,id]);
 return id;
}
export async function recordProvisioningOutcome(db:PoolClient,input:{registrationId:string;revision:number;schoolId:string;nomineeId:string;authorizationId:string;actorId:string}){
 await db.query(`INSERT INTO organisation.school_provisioning_outcomes(registration_id,registration_revision,school_id,nominee_person_id,authorization_id)
 VALUES($1,$2,$3,$4,$5)`,[input.registrationId,input.revision,input.schoolId,input.nomineeId,input.authorizationId]);
 await db.query(`INSERT INTO audit.events(actor_person_id,action,resource_type,resource_id,decision,reason)
 VALUES($1,'school.registration.provision','SCHOOL_REGISTRATION',$2,'ALLOW','school_principal_provisioned')`,[input.actorId,input.registrationId]);
}
