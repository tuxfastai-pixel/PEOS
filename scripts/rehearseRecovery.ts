import assert from "node:assert/strict";
import { Pool } from "pg";
import { assertSchoolAdmin, assertSchoolPrincipal, listAdminSchools } from "../domains/school-admin/service";
import { getTeacherContext } from "../domains/teacher/context";
import { teacherCanAccessLearner } from "../domains/learner/context";

// Fixed synthetic IDs; this script accepts only the disposable CI databases.
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const schoolA=id(101),schoolB=id(102);
const classA=id(201),classUnassigned=id(202),classB=id(203);
const principal=id(301),admin=id(302),teacher=id(303),revokedTeacher=id(304);
const learnerA=id(305),learnerUnassigned=id(306),learnerB=id(307),principalB=id(308);
const allowAudit=id(401),denyAudit=id(402);
const mode=process.argv[2];
const source="peos_restore_source",target="peos_restore_test";

function checkedUrl():string{
  assert.equal(process.env.CI,"true","Recovery drill is CI-only");
  assert.ok(mode==="seed"||mode==="verify","Specify seed or verify");
  const value=process.env.DATABASE_URL;
  assert.ok(value,"DATABASE_URL required");
  const url=new URL(value);
  assert.ok(["postgres:","postgresql:"].includes(url.protocol));
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname),"Recovery drill requires the local PostgreSQL service");
  assert.equal(url.port,"5432");
  assert.equal(url.username,"postgres");
  assert.ok(!url.search&&!url.hash);
  assert.ok(mode==="seed"?url.pathname==="/"+source:[source,target].some(name=>url.pathname==="/"+name),"Only disposable recovery databases are allowed");
  return value;
}

async function seed(pool:Pool){
  const db=await pool.connect();
  try{
    await db.query("BEGIN");
    await db.query("INSERT INTO identity.persons(id) SELECT unnest($1::uuid[])",[[principal,admin,teacher,revokedTeacher,learnerA,learnerUnassigned,learnerB,principalB]]);
    await db.query("INSERT INTO organisation.organisations(id,organisation_type,display_name) VALUES ($1,'SCHOOL','CI recovery school A'),($2,'SCHOOL','CI recovery school B')",[schoolA,schoolB]);
    await db.query("INSERT INTO organisation.classes(id,school_id,name,academic_year) VALUES ($1,$4,'CI class A',2027),($2,$4,'CI unassigned class',2027),($3,$5,'CI other school class',2027)",[classA,classUnassigned,classB,schoolA,schoolB]);
    for(const [person,school,type] of [[principal,schoolA,"STAFF"],[admin,schoolA,"STAFF"],[teacher,schoolA,"STAFF"],[revokedTeacher,schoolA,"STAFF"],[learnerA,schoolA,"LEARNER"],[learnerUnassigned,schoolA,"LEARNER"],[learnerB,schoolB,"LEARNER"],[principalB,schoolB,"STAFF"]]){
      await db.query("INSERT INTO organisation.memberships(person_id,organisation_id,membership_type) VALUES ($1,$2,$3)",[person,school,type]);
    }
    for(const [person,school,role,status] of [[principal,schoolA,"PRINCIPAL","ACTIVE"],[admin,schoolA,"SCHOOL_ADMINISTRATOR","ACTIVE"],[teacher,schoolA,"TEACHER","ACTIVE"],[revokedTeacher,schoolA,"TEACHER","ENDED"],[principalB,schoolB,"PRINCIPAL","ACTIVE"]]){
      const created=await db.query("INSERT INTO access.role_assignments(person_id,organisation_id,role_id,status,ends_at) SELECT $1,$2,id,$4,CASE WHEN $4='ENDED' THEN now() ELSE NULL END FROM access.roles WHERE code=$3",[person,school,role,status]);
      assert.equal(created.rowCount,1,"Expected exactly one seeded role assignment");
    }
    await db.query("INSERT INTO organisation.teacher_assignments(teacher_person_id,school_id,class_id,status,ends_at) VALUES ($1,$3,$4,'ACTIVE',NULL),($1,$3,$5,'ENDED',now()),($2,$3,$4,'ACTIVE',NULL)",[teacher,revokedTeacher,schoolA,classA,classUnassigned]);
    for(const [person,school,cls,reference] of [[learnerA,schoolA,classA,"CI-RECOVERY-A"],[learnerUnassigned,schoolA,classUnassigned,"CI-RECOVERY-UNASSIGNED"],[learnerB,schoolB,classB,"CI-RECOVERY-B"]]){
      await db.query("INSERT INTO organisation.class_memberships(class_id,learner_person_id) VALUES ($1,$2)",[cls,person]);
      await db.query("INSERT INTO identity.person_names(person_id,given_name,family_name) VALUES ($1,'Synthetic','Recovery')",[person]);
      await db.query("INSERT INTO organisation.learner_registrations(school_id,learner_person_id,admission_number,created_by) VALUES ($1,$2,$3,$4)",[school,person,reference,school===schoolA?principal:principalB]);
    }
    await db.query("INSERT INTO audit.events(id,actor_person_id,action,resource_type,resource_id,decision,reason,metadata) VALUES ($1,$3,'ci.recovery_fixture','SCHOOL',$4::uuid::text,'ALLOW','synthetic approved fixture',jsonb_build_object('synthetic',true)),($2,$3,'ci.recovery_fixture','SCHOOL',$5::uuid::text,'DENY','synthetic denied fixture',jsonb_build_object('synthetic',true))",[allowAudit,denyAudit,teacher,schoolA,schoolB]);
    await db.query("COMMIT");
  }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}

async function verify(pool:Pool){
  const active=await getTeacherContext(pool,teacher);
  assert.equal(active?.schoolId,schoolA);
  assert.deepEqual(active?.classIds,[classA]);
  assert.deepEqual(active?.classes,[{id:classA,name:"CI class A",academicYear:2027}]);
  assert.equal(await getTeacherContext(pool,revokedTeacher),null);
  assert.equal(await teacherCanAccessLearner(pool,teacher,learnerA,schoolA),true);
  assert.equal(await teacherCanAccessLearner(pool,teacher,learnerUnassigned,schoolA),false);
  assert.equal(await teacherCanAccessLearner(pool,teacher,learnerB,schoolB),false);
  assert.equal(await teacherCanAccessLearner(pool,revokedTeacher,learnerA,schoolA),false);
  await assertSchoolAdmin(pool,admin,schoolA);
  await assertSchoolPrincipal(pool,principal,schoolA);
  await assert.rejects(assertSchoolAdmin(pool,admin,schoolB),/SCHOOL_ADMIN_REQUIRED/);
  await assert.rejects(assertSchoolPrincipal(pool,admin,schoolA),/SCHOOL_PRINCIPAL_REQUIRED/);
  assert.deepEqual(await listAdminSchools(pool,admin),[{id:schoolA,displayName:"CI recovery school A",principal:false}]);
  assert.deepEqual(await listAdminSchools(pool,principal),[{id:schoolA,displayName:"CI recovery school A",principal:true}]);
  const registrations=await pool.query("SELECT admission_number,school_id FROM organisation.learner_registrations WHERE learner_person_id=ANY($1::uuid[]) ORDER BY admission_number",[[learnerA,learnerUnassigned,learnerB]]);
  assert.deepEqual(registrations.rows,[{admission_number:"CI-RECOVERY-A",school_id:schoolA},{admission_number:"CI-RECOVERY-B",school_id:schoolB},{admission_number:"CI-RECOVERY-UNASSIGNED",school_id:schoolA}]);
  const audit=await pool.query("SELECT id,actor_person_id,resource_id,decision,metadata FROM audit.events WHERE id=ANY($1::uuid[]) ORDER BY id",[[allowAudit,denyAudit]]);
  assert.deepEqual(audit.rows,[{id:allowAudit,actor_person_id:teacher,resource_id:schoolA,decision:"ALLOW",metadata:{synthetic:true}},{id:denyAudit,actor_person_id:teacher,resource_id:schoolB,decision:"DENY",metadata:{synthetic:true}}]);
  const boundary=await pool.query(`
    SELECT has_table_privilege('peos_finance_test_runtime','access.family_billing_grants','SELECT') AS grant_read,
      (SELECT relrowsecurity FROM pg_class WHERE oid='access.family_billing_grants'::regclass) AS rls_enabled,
      EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='access' AND tablename='family_billing_grants'
        AND policyname='finance_preview_billing_read' AND 'peos_finance_test_runtime'=ANY(roles)) AS scoped_policy,
      NOT has_table_privilege('peos_finance_test_runtime','audit.events','UPDATE') AS no_audit_update,
      NOT has_table_privilege('peos_finance_test_runtime','audit.events','DELETE') AS no_audit_delete
  `);
  assert.deepEqual(boundary.rows,[{grant_read:true,rls_enabled:true,scoped_policy:true,no_audit_update:true,no_audit_delete:true}]);
  console.log("Synthetic PEOS recovery: current school/class access, revocation, admin/principal boundaries, learner references, audit history and ACL/RLS checks passed");
}

async function main(){
  const value=checkedUrl();
  const pool=new Pool({connectionString:value});
  try{
    const database=(await pool.query("SELECT current_database() AS name")).rows[0]?.name;
    assert.equal(database,new URL(value).pathname.slice(1));
    if(mode==="seed")await seed(pool);
    await verify(pool);
  }finally{await pool.end();}
}

main().catch(error=>{console.error(error);process.exitCode=1;});
