import { createRoute, z } from "@hono/zod-openapi";
import {
  checkEndpointTarget,
  encryptSecret,
  firstRow,
  generateSigningSecret,
  importMasterKey,
  type LimiterHealth,
} from "@wds/core";
import type { LimiterApi } from "@wds/limiter/contract";
import type { Sql } from "postgres";
import { decodeCursor, encodeCursor } from "../cursor";
import { wakeDispatcher } from "../dispatcher";
import { ApiError } from "../errors";
import { errorResponses } from "../openapi";
import { parkDeliveries, unparkDeliveries } from "../parking";
import { createRouter } from "../router";

const MAX_SUBSCRIPTIONS = 50;
const MAX_REPLAY = 1000;
const EndpointUrl = z.url().max(2048);

const SubscriptionPattern = z
  .string()
  .regex(
    /^(\*|[a-z0-9_]+(\.[a-z0-9_]+)*(\.\*)?)$/,
    "Must be *, an event type, or a prefix ending in .*",
  );

const Subscriptions = z
  .array(SubscriptionPattern)
  .min(1, "Choose at least one event type to receive, or * for all of them")
  .max(MAX_SUBSCRIPTIONS, `Up to ${MAX_SUBSCRIPTIONS} subscriptions`);

const CreateEndpointBody = z.object({
  url: EndpointUrl,
  description: z.string().max(500).default(""),
  subscriptions: Subscriptions,
  rate_limit_per_s: z.number().int().min(1).max(10_000).default(50),
  concurrency_limit: z.number().int().min(1).max(100).default(5),
});

const Endpoint = z.object({
  id: z.string(),
  url: z.string(),
  description: z.string(),
  state: z.string(),
  subscriptions: z.array(z.string()),
  rate_limit_per_s: z.number(),
  concurrency_limit: z.number(),
  created_at: z.string(),
  deliveries_24h: z.object({ succeeded: z.number(), dead: z.number(), pending: z.number() }),
  last_delivery_at: z.string().nullable(),
});

const CreatedEndpoint = Endpoint.extend({
  signing_secret: z.string(),
});

// Edit: any of the fields create takes, at least one. Subscriptions replace the whole set.
const UpdateEndpointBody = z
  .object({
    url: EndpointUrl,
    description: z.string().max(500),
    subscriptions: Subscriptions,
    rate_limit_per_s: z.number().int().min(1).max(10_000),
    concurrency_limit: z.number().int().min(1).max(100),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: "Give at least one field to change" });

// How long a rotated-out secret keeps signing, so receivers can switch over without failing.
const SECRET_GRACE = "24 hours";

const RotatedSecret = z.object({
  signing_secret: z.string(), // the new one, shown only in this response
  previous_expires_at: z.string().nullable(), // when the old one stops signing
});

// What the test event carries, so a receiver can tell it apart from real ones.
const TEST_EVENT_TYPE = "webhook.test";

const TestSent = z.object({
  delivery_id: z.string(), // watch it with GET /api/deliveries/{id}
  event_id: z.string(),
});

const EndpointParams = z.object({
  id: z.uuid(),
});

const createEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Create an endpoint",
  method: "post",
  path: "/",
  request: {
    body: { content: { "application/json": { schema: CreateEndpointBody } }, required: true },
  },
  responses: {
    ...errorResponses,
    201: {
      description: "Endpoint created. The signing secret is only shown in this response.",
      content: { "application/json": { schema: CreatedEndpoint } },
    },
  },
});

const updateEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Change an endpoint",
  method: "patch",
  path: "/{id}",
  request: {
    params: z.object({ id: z.uuid() }),
    body: { content: { "application/json": { schema: UpdateEndpointBody } }, required: true },
  },
  responses: {
    ...errorResponses,
    200: {
      description:
        "Endpoint changed. A new URL is checked like a new endpoint's; new subscriptions apply to events from now on.",
      content: { "application/json": { schema: Endpoint } },
    },
  },
});

const rotateSecret = createRoute({
  tags: ["Endpoints"],
  summary: "Rotate the signing secret",
  method: "post",
  path: "/{id}/rotate-secret",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    ...errorResponses,
    201: {
      description: `A new signing secret, shown only in this response. The old one keeps signing for ${SECRET_GRACE}, so every webhook carries both signatures until then.`,
      content: { "application/json": { schema: RotatedSecret } },
    },
  },
});

const testEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Send a test event",
  method: "post",
  path: "/{id}/test",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    ...errorResponses,
    202: {
      description: `A sample ${TEST_EVENT_TYPE} event, delivered to this endpoint only, like any other delivery.`,
      content: { "application/json": { schema: TestSent } },
    },
  },
});

const listEndpoints = createRoute({
  tags: ["Endpoints"],
  summary: "List endpoints",
  method: "get",
  path: "/",
  responses: {
    ...errorResponses,
    200: {
      description: "The tenant's endpoints",
      content: { "application/json": { schema: z.object({ endpoints: z.array(Endpoint) }) } },
    },
  },
});

const getEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Get an endpoint",
  method: "get",
  path: "/{id}",
  request: { params: EndpointParams },
  responses: {
    ...errorResponses,
    200: {
      description: "One endpoint",
      content: { "application/json": { schema: Endpoint } },
    },
  },
});

const pauseEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Pause an endpoint",
  method: "post",
  path: "/{id}/pause",
  request: { params: EndpointParams },
  responses: {
    ...errorResponses,
    200: {
      description: "The endpoint, paused: nothing is sent to it until it's resumed",
      content: { "application/json": { schema: Endpoint } },
    },
  },
});

const resumeEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Resume an endpoint",
  method: "post",
  path: "/{id}/resume",
  request: { params: EndpointParams },
  responses: {
    ...errorResponses,
    200: {
      description: "The endpoint, active again: its waiting deliveries are due now",
      content: { "application/json": { schema: Endpoint } },
    },
  },
});

const deleteEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Delete an endpoint",
  method: "delete",
  path: "/{id}",
  request: { params: EndpointParams },
  responses: {
    ...errorResponses,
    200: {
      description: "Endpoint deleted, and its pending deliveries cancelled",
      content: {
        "application/json": {
          schema: z.object({ id: z.string(), cancelled_deliveries: z.number() }),
        },
      },
    },
  },
});

const ReplayBody = z.object({
  since: z.iso.datetime({ offset: true }), // events created at or after
  until: z.iso.datetime({ offset: true }), // events created before
  limit: z.number().int().min(1).max(MAX_REPLAY).default(500),
  cursor: z.string().max(200).optional(), // next_cursor from the previous call
});

const replayEndpoint = createRoute({
  tags: ["Endpoints"],
  summary: "Replay past events to an endpoint",
  method: "post",
  path: "/{id}/replay",
  request: {
    params: EndpointParams,
    body: { content: { "application/json": { schema: ReplayBody } }, required: true },
  },
  responses: {
    ...errorResponses,
    202: {
      description:
        "New deliveries to this endpoint for up to limit matching events, oldest first. Call again with next_cursor until it's null.",
      content: {
        "application/json": {
          schema: z.object({
            deliveries_created: z.number(),
            next_cursor: z.string().nullable(),
          }),
        },
      },
    },
  },
});

type ReplayRow = {
  created: number;
  more: boolean;
  last_position: string | null;
  last_id: string | null;
};

// healthy: sending normally. degraded: the endpoint is throttling us, or at least half of the
// recent attempts failed. disabled: its breaker tripped. paused: it, its tenant or everything is.
const Health = z.enum(["healthy", "degraded", "disabled", "paused"]);

const EndpointHealth = z.object({
  id: z.string(),
  state: z.string(),
  health: Health,
  probe_at: z.string().nullable(), // disabled: when the next probe may go
  // What the endpoint's limiter knows, since it last started; null when it can't be reached.
  limiter: z
    .object({
      rate_limit_per_s: z.number(),
      current_rate_per_s: z.number(), // lower than the limit while recovering from a throttle
      concurrency_limit: z.number(),
      slots_in_use: z.number(),
      throttled_until: z.string().nullable(),
      breaker: z.string(),
      recent_attempts: z.number(), // the breaker's window: sent attempts in the last 10 minutes
      recent_failures: z.number(),
    })
    .nullable(),
});

const getEndpointHealth = createRoute({
  tags: ["Endpoints"],
  summary: "Endpoint health and breaker state",
  method: "get",
  path: "/{id}/health",
  request: { params: EndpointParams },
  responses: {
    ...errorResponses,
    200: {
      description: "How the endpoint is doing: its state in Postgres, and what its limiter sees",
      content: { "application/json": { schema: EndpointHealth } },
    },
  },
});

type HealthRow = {
  state: string;
  probe_at: Date | null;
  rate_limit_per_s: number;
  concurrency_limit: number;
  paused: boolean;
};

type EndpointRow = {
  id: string;
  url: string;
  description: string;
  state: string;
  subscriptions: string[];
  rate_limit_per_s: number;
  concurrency_limit: number;
  created_at: Date;
  succeeded_24h: number;
  dead_24h: number;
  pending_24h: number;
  last_delivery_at: Date | null;
};

export const endpoints = createRouter();

endpoints.openapi(createEndpoint, async (c) => {
  const body = c.req.valid("json");
  const sql = c.get("sql");

  const tenantId = c.get("tenantId");

  await checkUrl(c.env, body.url);
  const master = await importMasterKey(c.env.MASTER_KEY_V1, 1);
  const patterns = [...new Set(body.subscriptions)];

  const { id, secret } = await sql.begin(async (tx) => {
    const { id } = firstRow(
      await tx<{ id: string }[]>`
              insert into endpoints (tenant_id, url, description, rate_limit_per_s, concurrency_limit)
              values (${tenantId}, ${body.url}, ${body.description},
                      ${body.rate_limit_per_s}, ${body.concurrency_limit})
              returning id
            `,
    );

    await tx`
          insert into endpoint_subscriptions (endpoint_id, event_type_pattern)
          select ${id}, pattern from jsonb_array_elements_text(${tx.json(patterns)}) as pattern
        `;

    const secret = generateSigningSecret();
    const encrypted = await encryptSecret(secret, id, master);
    await tx`
        insert into endpoint_secrets
          (endpoint_id, secret_ciphertext, secret_iv, dek_ciphertext, dek_iv, kek_version)
        values
          (${id}, ${encrypted.secretCiphertext}, ${encrypted.secretIv},
           ${encrypted.dekCiphertext}, ${encrypted.dekIv}, ${encrypted.kekVersion})
      `;

    return { id, secret };
  });

  const endpoint = firstRow(await selectEndpoints(sql, tenantId, id));
  return c.json({ ...toResponse(endpoint), signing_secret: secret }, 201);
});

endpoints.openapi(listEndpoints, async (c) => {
  const rows = await selectEndpoints(c.get("sql"), c.get("tenantId"));
  return c.json({ endpoints: rows.map(toResponse) }, 200);
});
endpoints.openapi(getEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  return c.json(toResponse(await findEndpoint(c.get("sql"), c.get("tenantId"), id)), 200);
});

// Pausing a disabled endpoint replaces its breaker state, so probe_at goes too. The flag is set
// first, so the Delivery Worker parks anything claimed from now on, then the waiting deliveries
// are parked. Parking runs even if it was already paused, so a retry finishes the job.
endpoints.openapi(pauseEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  await sql`
        update endpoints
        set state = 'paused', probe_at = null
        where id = ${id} and tenant_id = ${tenantId} and state in ('active', 'disabled')
      `;
  const endpoint = await findEndpoint(sql, tenantId, id);
  await parkDeliveries(sql, [id]);
  return c.json(toResponse(endpoint), 200);
});

// The flag is cleared first, so endpoint_holds already sees it when the parked deliveries are let
// go (except any its tenant, or a global pause, still holds). The un-park runs even if it wasn't
// paused, so a retry finishes the job.
endpoints.openapi(resumeEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  await sql`
        update endpoints set state = 'active'
        where id = ${id} and tenant_id = ${tenantId} and state = 'paused'
      `;
  const endpoint = await findEndpoint(sql, tenantId, id);
  if ((await unparkDeliveries(sql, [id])) > 0) {
    c.executionCtx.waitUntil(wakeDispatcher(c.env));
  }
  return c.json(toResponse(endpoint), 200);
});

// Deleting keeps the row (deliveries refer to it) and cancels every pending delivery, parked ones
// included. One being sent right now finds its queue row gone, so its outcome is recorded as stale.
endpoints.openapi(deleteEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const [row] = await c.get("sql")<{ deleted: boolean; cancelled: number }[]>`
      with deleted as (
        update endpoints
        set state = 'deleted', probe_at = null
        where id = ${id} and tenant_id = ${c.get("tenantId")} and state <> 'deleted'
        returning id
      ),
      dequeued as (
        delete from delivery_queue q
        using deleted
        where q.endpoint_id = deleted.id
        returning q.delivery_id, q.delivery_created_at
      ),
      cancelled as (
        update deliveries d
        set state = 'cancelled', finished_at = now()
        from dequeued
        where d.id = dequeued.delivery_id and d.created_at = dequeued.delivery_created_at
          and d.state = 'pending'
        returning d.id
      )
      select exists (select 1 from deleted) as deleted,
             (select count(*) from cancelled)::int as cancelled
    `;
  if (!row?.deleted) {
    throw new ApiError(404, "not_found", "Endpoint not found");
  }
  return c.json({ id, cancelled_deliveries: row.cancelled }, 200);
});

endpoints.openapi(getEndpointHealth, async (c) => {
  const { id } = c.req.valid("param");
  const [row] = await c.get("sql")<HealthRow[]>`
        select e.state, e.probe_at, e.rate_limit_per_s, e.concurrency_limit, h.paused
        from endpoints e
        join endpoint_holds h on h.endpoint_id = e.id
        where e.id = ${id} and e.tenant_id = ${c.get("tenantId")} and e.state <> 'deleted'
      `;
  if (!row) {
    throw new ApiError(404, "not_found", "Endpoint not found");
  }
  const limiter = await limiterHealth(c.env, id, row);
  return c.json(
    {
      id,
      state: row.state,
      health: healthOf(row, limiter),
      probe_at: row.probe_at?.toISOString() ?? null,
      limiter:
        limiter === null
          ? null
          : {
              rate_limit_per_s: row.rate_limit_per_s,
              current_rate_per_s: Math.round(limiter.ratePerSecond * 10) / 10,
              concurrency_limit: row.concurrency_limit,
              slots_in_use: limiter.slotsInUse,
              throttled_until:
                limiter.pausedUntil === null ? null : new Date(limiter.pausedUntil).toISOString(),
              breaker: limiter.breaker,
              recent_attempts: limiter.recentAttempts,
              recent_failures: limiter.recentFailures,
            },
    },
    200,
  );
});

// Re-sends the tenant's events from a time range to this endpoint (a backfill after an outage), as
// new deliveries due now. Every event the endpoint's subscriptions match today counts, even from
// before it existed, but not events whose own deliveries haven't been created yet: those still get
// theirs. Each one carries its event's id as webhook-id, so a consumer that dedupes skips what it
// already has. At most limit per call: the cursor says where the next call starts.
endpoints.openapi(replayEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  if (Date.parse(body.since) >= Date.parse(body.until)) {
    throw new ApiError(400, "invalid_request", "since must be before until");
  }
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  await findEndpoint(sql, tenantId, id);
  const after = body.cursor === undefined ? null : decodeCursor(body.cursor);

  // One more than limit is picked, to tell whether another call is needed.
  const row = firstRow(
    await sql<ReplayRow[]>`
        with picked as (
          select ev.id, ev.created_at
          from events ev
          where ev.tenant_id = ${tenantId}
            and ev.created_at >= ${body.since} and ev.created_at < ${body.until}
            and ev.deliveries_created_at is not null
            ${after === null ? sql`` : sql`and (ev.created_at, ev.id) > (${after.position}::text::timestamptz, ${after.id})`}
            and exists (
              select 1 from endpoint_subscriptions s
              where s.endpoint_id = ${id} and event_type_matches(s.event_type_pattern, ev.type)
            )
          order by ev.created_at, ev.id
          limit ${body.limit + 1}
        ),
        page as (
          select id, created_at from picked order by created_at, id limit ${body.limit}
        ),
        created as (
          insert into deliveries (tenant_id, event_id, event_created_at, endpoint_id)
          select ${tenantId}::uuid, id, created_at, ${id}::uuid from page
          returning id, created_at
        ),
        queued as (
          insert into delivery_queue (delivery_id, delivery_created_at, tenant_id, endpoint_id, next_attempt_at)
          select id, created_at, ${tenantId}::uuid, ${id}::uuid, now() from created
        ),
        tenants as (
          insert into tenants_with_work (tenant_id)
          select ${tenantId}::uuid where exists (select 1 from created)
          on conflict do nothing
        ),
        last as (
          select created_at::text as position, id from page order by created_at desc, id desc limit 1
        )
        select (select count(*) from created)::int as created,
               (select count(*) from picked) > ${body.limit} as more,
               (select position from last) as last_position,
               (select id from last) as last_id
      `,
  );
  if (row.created > 0) {
    c.executionCtx.waitUntil(wakeDispatcher(c.env));
  }
  const nextCursor =
    row.more && row.last_position !== null && row.last_id !== null
      ? encodeCursor({ position: row.last_position, id: row.last_id })
      : null;
  return c.json({ deliveries_created: row.created, next_cursor: nextCursor }, 202);
});

// Asks the endpoint's limiter Durable Object (one per endpoint, named by its id) for its state.
// If it can't be reached, the answer still has what Postgres knows.
async function limiterHealth(env: Env, id: string, row: HealthRow): Promise<LimiterHealth | null> {
  const limiters = env.LIMITER as DurableObjectNamespace<LimiterApi>;
  try {
    return await limiters
      .getByName(id)
      .health({ ratePerSecond: row.rate_limit_per_s, concurrency: row.concurrency_limit });
  } catch (error) {
    console.error(`endpoint ${id}: limiter unreachable`, error);
    return null;
  }
}

// Postgres decides paused and disabled. The limiter's breaker counts too: if recording a trip
// failed, Postgres still says active while the limiter holds sends back.
function healthOf(row: HealthRow, limiter: LimiterHealth | null): z.infer<typeof Health> {
  if (row.paused) {
    return "paused";
  }
  if (row.state === "disabled" || (limiter !== null && limiter.breaker !== "closed")) {
    return "disabled";
  }
  if (
    limiter !== null &&
    (limiter.pausedUntil !== null ||
      limiter.ratePerSecond < row.rate_limit_per_s ||
      (limiter.recentFailures > 0 && limiter.recentFailures * 2 >= limiter.recentAttempts))
  ) {
    return "degraded";
  }
  return "healthy";
}

async function findEndpoint(sql: Sql, tenantId: string, id: string): Promise<EndpointRow> {
  const [row] = await selectEndpoints(sql, tenantId, id);
  if (!row) {
    throw new ApiError(404, "not_found", "Endpoint not found");
  }
  return row;
}

// Refuses a URL the system mustn't send to: not http(s), or a private or local address (unless
// ALLOW_LOCAL_ENDPOINTS, for local development). Used when an endpoint is created or its URL
// changes.
async function checkUrl(env: Env, url: string): Promise<void> {
  let problem: string | null;
  try {
    problem = await checkEndpointTarget(url, { allowLocal: env.ALLOW_LOCAL_ENDPOINTS === "true" });
  } catch (err) {
    console.error("endpoint host lookup failed", err);
    throw new ApiError(
      503,
      "dns_lookup_failed",
      "Could not look up the endpoint host name, try again",
    );
  }
  if (problem !== null) {
    throw new ApiError(422, "endpoint_url_not_allowed", `Endpoint URL ${problem}`);
  }
}

function selectEndpoints(sql: Sql, tenantId: string, endpointId?: string) {
  return sql<EndpointRow[]>`
      select e.id, e.url, e.description, e.state, e.rate_limit_per_s, e.concurrency_limit,
             e.created_at, subs.subscriptions, recent.succeeded_24h, recent.dead_24h,
             recent.pending_24h, newest.last_delivery_at
      from endpoints e
      cross join lateral (
        select coalesce(jsonb_agg(s.event_type_pattern order by s.event_type_pattern), '[]')
                 as subscriptions
        from endpoint_subscriptions s
        where s.endpoint_id = e.id
      ) subs
      cross join lateral (
        select count(*) filter (where d.state = 'succeeded')::int as succeeded_24h,
               count(*) filter (where d.state = 'dead')::int as dead_24h,
               count(*) filter (where d.state = 'pending')::int as pending_24h
        from deliveries d
        where d.endpoint_id = e.id and d.created_at >= now() - interval '24 hours'
      ) recent
      left join lateral (
        select d.created_at as last_delivery_at
        from deliveries d
        where d.endpoint_id = e.id
        order by d.created_at desc
        limit 1
      ) newest on true
      where e.tenant_id = ${tenantId}
        and e.state <> 'deleted'
        ${endpointId === undefined ? sql`` : sql`and e.id = ${endpointId}`}
      order by e.created_at
    `;
}

function toResponse(row: EndpointRow) {
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    state: row.state,
    subscriptions: row.subscriptions,
    rate_limit_per_s: row.rate_limit_per_s,
    concurrency_limit: row.concurrency_limit,
    created_at: row.created_at.toISOString(),
    deliveries_24h: { succeeded: row.succeeded_24h, dead: row.dead_24h, pending: row.pending_24h },
    last_delivery_at: row.last_delivery_at?.toISOString() ?? null,
  };
}

// Changes only the fields given, in one transaction. The Delivery Worker reads the URL and limits
// afresh with every delivery it claims, so changes apply from the next one.
endpoints.openapi(updateEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  if (body.url !== undefined) {
    await checkUrl(c.env, body.url);
  }
  const { subscriptions, ...fields } = body;

  await sql.begin(async (tx) => {
    // Locks the row, so two edits at once happen one after the other.
    const [found] = await tx`
        select 1 from endpoints
        where id = ${id} and tenant_id = ${tenantId} and state <> 'deleted'
        for update
      `;
    if (!found) {
      throw new ApiError(404, "not_found", "Endpoint not found");
    }
    if (Object.keys(fields).length > 0) {
      await tx`update endpoints set ${tx(fields)} where id = ${id}`;
    }
    if (subscriptions !== undefined) {
      await tx`delete from endpoint_subscriptions where endpoint_id = ${id}`;
      await tx`
          insert into endpoint_subscriptions (endpoint_id, event_type_pattern)
          select ${id}, pattern
          from jsonb_array_elements_text(${tx.json([...new Set(subscriptions)])}) as pattern
        `;
    }
  });
  return c.json(toResponse(await findEndpoint(sql, tenantId, id)), 200);
});

// The current secret gets an expiry, a new one is added, and both sign every webhook until the
// expiry: the Delivery Worker signs with each unexpired secret. A secret that already has an
// expiry (from an earlier rotation) keeps it.
endpoints.openapi(rotateSecret, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  const master = await importMasterKey(c.env.MASTER_KEY_V1, 1);
  const secret = generateSigningSecret();
  const encrypted = await encryptSecret(secret, id, master);

  const previousExpiresAt = await sql.begin(async (tx) => {
    // Locks the endpoint, so two rotations at once happen one after the other.
    const [found] = await tx`
        select 1 from endpoints
        where id = ${id} and tenant_id = ${tenantId} and state <> 'deleted'
        for update
      `;
    if (!found) {
      throw new ApiError(404, "not_found", "Endpoint not found");
    }
    const [previous] = await tx<{ expires_at: Date }[]>`
        update endpoint_secrets
        set expires_at = now() + ${SECRET_GRACE}::interval
        where endpoint_id = ${id} and expires_at is null
        returning expires_at
      `;
    await tx`
        insert into endpoint_secrets
          (endpoint_id, secret_ciphertext, secret_iv, dek_ciphertext, dek_iv, kek_version)
        values
          (${id}, ${encrypted.secretCiphertext}, ${encrypted.secretIv},
           ${encrypted.dekCiphertext}, ${encrypted.dekIv}, ${encrypted.kekVersion})
      `;
    return previous?.expires_at ?? null;
  });
  return c.json(
    { signing_secret: secret, previous_expires_at: previousExpiresAt?.toISOString() ?? null },
    201,
  );
});

// A sample event and its one delivery, queued like any other, so the test goes through the real
// path: signing, limits, retries, and the response recorded. The event is created with its
// deliveries already made (deliveries_created_at), so the Creator gives it no others.
endpoints.openapi(testEndpoint, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  const endpoint = await findEndpoint(sql, tenantId, id);
  if (endpoint.state !== "active") {
    throw new ApiError(
      409,
      "endpoint_not_active",
      `This endpoint is ${endpoint.state}, so a test would wait unsent. Resume it first.`,
    );
  }
  const payload = { message: "A test webhook, sent from the dashboard.", endpoint_id: id };
  const sent = firstRow(
    await sql<{ delivery_id: string; event_id: string }[]>`
        with event as (
          insert into events (tenant_id, type, payload, deliveries_created_at)
          values (${tenantId}, ${TEST_EVENT_TYPE}, ${sql.json(payload)}, now())
          returning id, created_at
        ),
        delivery as (
          insert into deliveries (tenant_id, event_id, event_created_at, endpoint_id)
          select ${tenantId}::uuid, id, created_at, ${id}::uuid from event
          returning id, created_at, event_id
        ),
        queued as (
          insert into delivery_queue
            (delivery_id, delivery_created_at, tenant_id, endpoint_id, next_attempt_at)
          select id, created_at, ${tenantId}::uuid, ${id}::uuid, now() from delivery
        ),
        work as (
          insert into tenants_with_work (tenant_id) values (${tenantId}) on conflict do nothing
        )
        select id as delivery_id, event_id from delivery
      `,
  );
  c.executionCtx.waitUntil(wakeDispatcher(c.env));
  return c.json(sent, 202);
});
