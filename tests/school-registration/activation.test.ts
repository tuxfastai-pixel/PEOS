import test from "node:test";
import assert from "node:assert/strict";
import { isSchoolActivationEnabled } from "../../domains/school-registration/activationGate";
import { activateInput, consentInput } from "../../domains/school-registration/activation";

const id = "9d254b4b-e3d6-4a4d-8e44-d2fe10273c72";
const preview = {VERCEL_ENV:"preview",PEOS_SCHOOL_ACTIVATION_REHEARSAL:"true",PEOS_SCHOOL_ACTIVATION_REQUEST_ID:id};
test("activation requires explicit preview opt-in and one exact request", () => {
  assert.equal(isSchoolActivationEnabled(id, {}), false);
  assert.equal(isSchoolActivationEnabled(id, {...preview,VERCEL_ENV:"production"}), false);
  assert.equal(isSchoolActivationEnabled(id, {...preview,PEOS_SCHOOL_ACTIVATION_REHEARSAL:"false"}), false);
  assert.equal(isSchoolActivationEnabled("different", preview), false);
  assert.equal(isSchoolActivationEnabled(id, preview), true);
});

test("activation needs explicit verification and an opaque test reference", () => {
  const input = {revision:2,authorityVerified:true,verificationRef:"TEST-ABC123"};
  assert.equal(activateInput.safeParse(input).success,true);
  assert.equal(activateInput.safeParse({...input,authorityVerified:false}).success,false);
  assert.equal(activateInput.safeParse({...input,verificationRef:"Person 12345678"}).success,false);
  assert.equal(activateInput.safeParse({...input,principalPersonId:id}).success,false);
  assert.equal(consentInput.safeParse({revision:2,confirmed:false}).success,false);
  assert.equal(consentInput.safeParse({revision:2,confirmed:true,email:"someone@example.test"}).success,false);
});
