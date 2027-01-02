import { ZodError } from "zod";
import { authenticateRequest } from "../../platform/session/authenticate";
import type { IntrospectedSession } from "../../platform/session/service";
import { AdminError } from "./service";
import { recordAuditEvent } from "../../platform/audit/service";
import { getDatabasePool } from "../../platform/db/pool";

export async function adminRequest(request: Request, action: (session: IntrospectedSession) => Promise<unknown>, status = 200, auditKind = {action:"school_admin.request",resourceType:"SchoolAdministration"}) {
  let actorPersonId: string | undefined;
  try {
    const session = await authenticateRequest(request);
    if (!session) return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
    actorPersonId = session.personId;
    return Response.json(await action(session), { status, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof AdminError) {
      if (actorPersonId) {
        try {
          await recordAuditEvent(getDatabasePool(), { actorPersonId, action: auditKind.action, resourceType: auditKind.resourceType,
            resourceId: new URL(request.url).pathname, decision: "DENY", reason: error.code });
        } catch { return Response.json({ error: "AUDIT_UNAVAILABLE" }, { status: 503 }); }
      }
      return Response.json({ error: error.code }, { status: error.status });
    }
    if (error instanceof ZodError) return Response.json({ error: "INVALID_INPUT" }, { status: 400 });
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    console.error("admin_request_failed", {
      operation: auditKind.action,
      method: request.method,
      databaseCode: typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "UNKNOWN",
    });
    return Response.json({ error: "ADMIN_SERVICE_UNAVAILABLE" }, { status: 503 });
  }
}

/** Bound school import bodies before per-row schema validation and persistence. */
export async function readAdminBatch(request:Request,key:"recipients"|"learners"):Promise<unknown>{
  const reader=request.body?.getReader();if(!reader)throw new AdminError("INVALID_INPUT",400);
  const chunks:Uint8Array[]=[];let size=0;
  try{
    for(;;){
      const part=await reader.read();if(part.done)break;
      size+=part.value.byteLength;
      if(size>65_536){await reader.cancel();throw new AdminError("INVALID_INPUT",413);}
      chunks.push(part.value);
    }
  }catch(error){
    if(error instanceof AdminError)throw error;
    throw new AdminError("INVALID_INPUT",400);
  }finally{reader.releaseLock();}
  let body:unknown;
  try{body=JSON.parse(Buffer.concat(chunks).toString("utf8"));}
  catch{throw new AdminError("INVALID_INPUT",400);}
  if(!body||typeof body!=="object"||Array.isArray(body))throw new AdminError("INVALID_INPUT",400);
  const values=(body as Record<string,unknown>)[key];
  if(!Array.isArray(values)||values.length<1||values.length>50)throw new AdminError("INVALID_INPUT",400);
  return body;
}
