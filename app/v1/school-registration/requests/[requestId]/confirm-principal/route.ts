import { adminRequest } from "@/domains/school-admin/http";
import { AdminError } from "@/domains/school-admin/service";
import { recipientConfiguration, verifiedRecipientBinding } from "@/domains/school-admin/recipient";
import { requestId } from "@/domains/school-registration/service";
import { readRegistrationBody } from "@/domains/school-registration/http";
import { confirmSchoolPrincipal } from "@/domains/school-registration/activation";
import { isSchoolActivationEnabled } from "@/domains/school-registration/activationGate";
import { getDatabasePool } from "@/platform/db/pool";

export async function POST(request: Request, {params}: {params: Promise<{requestId:string}>}) {
  return adminRequest(request, async session => {
    const id = requestId.parse((await params).requestId);
    if (!isSchoolActivationEnabled(id)) throw new AdminError("SCHOOL_ACTIVATION_UNAVAILABLE", 404);
    const externalToken = request.headers.get("x-psg-identity-token");
    if (!externalToken || externalToken.length > 16_384) throw new AdminError("VERIFIED_RECIPIENT_REQUIRED", 401);
    const pool = getDatabasePool();
    const body = await readRegistrationBody(request);
    const recipient = await verifiedRecipientBinding(pool,session.personId,externalToken,recipientConfiguration());
    return confirmSchoolPrincipal(pool, session.personId, id, recipient, body);
  }, 200, {action:"school.registration.confirm_principal",resourceType:"SCHOOL_REGISTRATION"});
}
