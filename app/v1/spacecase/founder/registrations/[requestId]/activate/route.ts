import { adminRequest } from "@/domains/school-admin/http";
import { requestId } from "@/domains/school-registration/service";
import { readRegistrationBody } from "@/domains/school-registration/http";
import { activateSchoolRegistration } from "@/domains/school-registration/activation";
import { getDatabasePool } from "@/platform/db/pool";

export async function POST(request: Request, {params}: {params: Promise<{requestId:string}>}) {
  return adminRequest(request, async session =>
    activateSchoolRegistration(getDatabasePool(),session.personId,requestId.parse((await params).requestId),await readRegistrationBody(request)),
  200, {action:"school.registration.activate",resourceType:"SCHOOL_REGISTRATION"});
}
