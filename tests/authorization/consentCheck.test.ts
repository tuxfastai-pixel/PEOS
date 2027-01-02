import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { POST } from "../../app/v1/consents/check/route";
import { hashBearerToken } from "../../platform/session/service";

test("consent check never reads grants for ordinary sessions, including matching client-supplied source", async t => {
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";
  const actor = randomUUID(), session = randomUUID(), otherParent = randomUUID(), learner = randomUUID();
  let queries = 0, audits = 0;
  const fakeQuery = t.mock.method(Pool.prototype, "query", async (sql: string, values: unknown[]) => {
    queries++;
    // Only session introspection and a minimal denial audit are permitted.
    if (sql.includes("UPDATE session.sessions")) {
      if (values[0] !== hashBearerToken("current-session")) return { rows: [] };
      return { rows: [{ session_id: session, person_id: actor, issued_at: new Date("2027-01-02T10:00:00Z"), expires_at: new Date("2027-01-02T20:00:00Z") }] };
    }
    assert.match(sql, /INSERT INTO audit\.events/);
    assert.equal(values[1], actor);
    assert.equal(values[2], "consent.check");
    assert.equal(values[3], "Consent");
    assert.equal(values[4], null);
    assert.equal(values[5], "DENY");
    assert.equal(values[6], "product_authority_unverified");
    assert.equal(values[7], "{}");
    audits++;
    return { rows: [] };
  });
  try {
    const input = { parentPersonId: otherParent, learnerPersonId: learner, purpose: "EDUCATIONAL_SUPPORT", sourceProduct: "SPACECASE", destinationProduct: "ATLAS" };
    const request = (token: string | null, body: string, sourceProduct?: string) => new Request("https://peos.example.test/v1/consents/check", {
      method: "POST", body,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(sourceProduct ? { "x-psg-source-product": sourceProduct } : {}) },
    });
    for (const token of [null, "revoked-session"]) {
      const req = request(token, JSON.stringify(input), input.sourceProduct);
      const response = await POST(req);
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "UNAUTHENTICATED" });
      assert.equal(req.bodyUsed, false);
      assert.equal(audits, 0);
    }
    for (const [body, header] of [[JSON.stringify(input), input.sourceProduct], [JSON.stringify({...input,parentPersonId:actor}), input.sourceProduct], [JSON.stringify(input), "FORGED"], ["{malformed", input.sourceProduct]]) {
      const req = request("current-session", body, header);
      const response = await POST(req);
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: "CONSENT_CHECK_UNAVAILABLE" });
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(req.bodyUsed, false);
    }
    assert.equal(audits, 4);
    assert.equal(queries, 9);
  } finally {
    fakeQuery.mock.restore();
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  }
});
