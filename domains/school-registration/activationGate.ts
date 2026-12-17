/** This release rehearses one explicitly selected synthetic request on Vercel Preview only. */
export function isSchoolActivationEnabled(
  requestId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.VERCEL_ENV === "preview" &&
    env.PEOS_SCHOOL_ACTIVATION_REHEARSAL === "true" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId) &&
    env.PEOS_SCHOOL_ACTIVATION_REQUEST_ID === requestId;
}
