import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { asBrowser } from "./api.ts";
import {
  connect,
  makeApiKey,
  makeDelivery,
  makeEndpoint,
  makeSession,
  makeTenant,
  reset,
} from "./db.ts";

const sql = connect();
afterAll(() => sql.end());
beforeEach(() => reset(sql));

type Onboarding = {
  steps: { event_type: boolean; endpoint: boolean; delivered: boolean; api_key: boolean };
  event_type: string | null;
  endpoint_id: string | null;
};

// As the dashboard asks it: signed in, not with an API key, since a key would count as step 4.
async function onboarding(cookie: string): Promise<Onboarding> {
  const response = await asBrowser("/api/onboarding", cookie);
  expect(response.status).toBe(200);
  return (await response.json()) as Onboarding;
}

describe("GET /api/onboarding", () => {
  it("has nothing done for a new tenant", async () => {
    const tenant = await makeTenant(sql);
    const { cookie } = await makeSession(sql, tenant);
    expect(await onboarding(cookie)).toEqual({
      steps: { event_type: false, endpoint: false, delivered: false, api_key: false },
      event_type: null,
      endpoint_id: null,
    });
  });

  it("marks each step done from the tenant's own data", async () => {
    const tenant = await makeTenant(sql);
    const { cookie } = await makeSession(sql, tenant);
    await makeApiKey(sql, tenant);
    await sql`insert into event_types (tenant_id, name) values (${tenant}, 'order.paid')`;
    const endpoint = await makeEndpoint(sql, tenant);
    const delivery = await makeDelivery(sql, tenant, endpoint); // a test.event, still pending

    let result = await onboarding(cookie);
    expect(result).toMatchObject({
      steps: { event_type: true, endpoint: true, delivered: false, api_key: true },
      event_type: "order.paid",
      endpoint_id: endpoint,
    });

    await sql`update deliveries set state = 'succeeded', finished_at = now() where id = ${delivery}`;
    result = await onboarding(cookie);
    expect(result.steps.delivered).toBe(true);
  });

  it("doesn't count a revoked key, another tenant's key, or a deleted endpoint", async () => {
    const tenant = await makeTenant(sql);
    const { cookie } = await makeSession(sql, tenant);
    await makeApiKey(sql, tenant);
    await sql`update api_keys set revoked_at = now() where tenant_id = ${tenant}`;
    const endpoint = await makeEndpoint(sql, tenant);
    await sql`update endpoints set state = 'deleted' where id = ${endpoint}`;
    await makeApiKey(sql, await makeTenant(sql));

    expect((await onboarding(cookie)).steps).toMatchObject({ endpoint: false, api_key: false });
  });
});
