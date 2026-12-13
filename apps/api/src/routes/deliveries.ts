import { createRoute, z } from "@hono/zod-openapi";
import { webhookBody } from "@wds/core";
import type { Fragment, Sql } from "postgres";
import { decodeCursor, encodeCursor } from "../cursor";
import { ApiError } from "../errors";
import { joinLastAttempt } from "../last-attempt";
import { errorResponses } from "../openapi";
import { createRouter } from "../router";

const MAX_PAGE = 100;

const Delivery = z.object({
  id: z.string(),
  event_id: z.string(),
  event_type: z.string().nullable(), // null once the event itself is past its retention
  endpoint_id: z.string(),
  endpoint_description: z.string().nullable(), // "Billing service"; null if the endpoint is gone
  endpoint_url: z.string().nullable(),
  state: z.string(),
  last_status: z.number().nullable(),
  last_error_kind: z.string().nullable(),
  attempt_count: z.number(),
  throttled_count: z.number(),
  failure_reason: z.string().nullable(),
  redelivered_from: z.string().nullable(),
  resolution: z.string().nullable(), // a dead delivery: redelivered or discarded, null while in the DLQ
  resolved_at: z.string().nullable(),
  next_attempt_at: z.string().nullable(),
  in_flight: z.boolean(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
});

const Attempt = z.object({
  attempt_number: z.number(),
  signed_timestamp: z.number(),
  outcome: z.string(),
  response_status: z.number().nullable(),
  response_body: z.string().nullable(),
  error_kind: z.string().nullable(),
  latency_ms: z.number().nullable(),
  stale: z.boolean(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
});

const DeliveryWithAttempts = Delivery.extend({
  attempts: z.array(Attempt),
  request_body: z.string().nullable(),
  other_deliveries: z.array(Delivery),
});

// What the receiver answered on the last attempt that counted: a class of HTTP status, or the
// error when no response came back.
const RESPONSES = ["2xx", "3xx", "4xx", "5xx", "timeout", "conn_refused"] as const;
type ResponseFilter = (typeof RESPONSES)[number];

// With no filter it's every delivery of the tenant (idx_deliveries_tenant). An event or an endpoint
// narrows it (idx_deliveries_event, idx_deliveries_endpoint); the rest narrows it further.
const ListQuery = z.object({
  event_id: z.uuid().optional(),
  endpoint_id: z.uuid().optional(),
  state: z.enum(["pending", "succeeded", "dead", "cancelled"]).optional(),
  response: z.enum(RESPONSES).optional(), // a delivery not tried yet matches none of them
  since: z.iso.datetime({ offset: true }).optional(), // created at or after
  until: z.iso.datetime({ offset: true }).optional(), // created before
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(50),
  cursor: z.string().max(200).optional(), // next_cursor from the previous page
});

const listDeliveries = createRoute({
  tags: ["Deliveries"],
  summary: "List deliveries",
  method: "get",
  path: "/",
  request: { query: ListQuery },
  responses: {
    ...errorResponses,
    200: {
      description:
        "The tenant's deliveries, newest first, optionally of one event or to one endpoint. Pass next_cursor as cursor for the next page; it's null on the last one.",
      content: {
        "application/json": {
          schema: z.object({ deliveries: z.array(Delivery), next_cursor: z.string().nullable() }),
        },
      },
    },
  },
});

const getDelivery = createRoute({
  tags: ["Deliveries"],
  summary: "Get a delivery with its attempts",
  method: "get",
  path: "/{id}",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    ...errorResponses,
    200: {
      description:
        "One delivery with every attempt (oldest first), the body it sent, and the same event's other deliveries",
      content: { "application/json": { schema: DeliveryWithAttempts } },
    },
  },
});

const cancelDelivery = createRoute({
  tags: ["Deliveries"],
  summary: "Cancel a delivery",
  method: "post",
  path: "/{id}/cancel",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    ...errorResponses,
    200: {
      description: "The delivery is cancelled: it won't be sent again",
      content: {
        "application/json": {
          schema: z.object({ id: z.string(), state: z.string(), finished_at: z.string() }),
        },
      },
    },
  },
});

type DeliveryRow = {
  id: string;
  event_id: string;
  event_created_at: string;
  event_type: string | null;
  endpoint_id: string;
  endpoint_description: string | null;
  endpoint_url: string | null;
  state: string;
  last_status: number | null;
  last_error_kind: string | null;
  attempt_count: number;
  throttled_count: number;
  failure_reason: string | null;
  redelivered_from: string | null;
  resolution: string | null;
  resolved_at: Date | null;
  next_attempt_at: Date | null;
  in_flight: boolean;
  created_at: Date;
  finished_at: Date | null;
  position: string; // created_at as text, which keeps the microseconds a Date would lose
};

type AttemptRow = {
  attempt_number: number;
  signed_timestamp: string;
  outcome: string;
  response_status: number | null;
  response_body_truncated: string | null;
  error_kind: string | null;
  latency_ms: number | null;
  stale: boolean;
  started_at: Date;
  finished_at: Date | null;
};

export const deliveries = createRouter();

deliveries.openapi(listDeliveries, async (c) => {
  const query = c.req.valid("query");
  const sql = c.get("sql");
  const after = query.cursor === undefined ? null : decodeCursor(query.cursor);

  // One more than the page, to tell whether another page follows.
  const rows = await selectDeliveries(
    sql,
    c.get("tenantId"),
    sql`
      ${query.event_id === undefined ? sql`` : sql`and d.event_id = ${query.event_id}`}
      ${query.endpoint_id === undefined ? sql`` : sql`and d.endpoint_id = ${query.endpoint_id}`}
      ${query.state === undefined ? sql`` : sql`and d.state = ${query.state}`}
      ${query.response === undefined ? sql`` : lastResponseIs(sql, query.response)}
      ${query.since === undefined ? sql`` : sql`and d.created_at >= ${query.since}`}
      ${query.until === undefined ? sql`` : sql`and d.created_at < ${query.until}`}
      ${after === null ? sql`` : sql`and (d.created_at, d.id) < (${after.position}::text::timestamptz, ${after.id})`}
    `,
    query.limit + 1,
  );

  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const nextCursor = rows.length > query.limit && last ? encodeCursor(last) : null;
  return c.json({ deliveries: page.map(toResponse), next_cursor: nextCursor }, 200);
});

deliveries.openapi(getDelivery, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const [row] = await selectDeliveries(sql, c.get("tenantId"), sql`and d.id = ${id}`, 1);
  if (!row) {
    throw new ApiError(404, "not_found", "Delivery not found");
  }

  // Only after the tenant check above: attempts have no tenant_id of their own. A dead delivery's
  // attempts move to dead_delivery_attempts when their partition is dropped, so read both.
  // started_at >= created_at changes nothing but lets Postgres skip older partitions.
  const attempts = await sql<AttemptRow[]>`
      select attempt_number, signed_timestamp, outcome, response_status, response_body_truncated,
        error_kind, latency_ms, stale, started_at, finished_at
      from delivery_attempts
      where delivery_id = ${id} and started_at >= ${row.created_at}
      union all
      select attempt_number, signed_timestamp, outcome, response_status, response_body_truncated,
        error_kind, latency_ms, stale, started_at, finished_at
      from dead_delivery_attempts
      where delivery_id = ${id}
      order by attempt_number, started_at
      `;
  const [event] = await sql<{ type: string; created_at: Date; payload: string }[]>`
      select type, created_at, payload::text as payload
      from events
      where id = ${row.event_id} and created_at = ${row.event_created_at}::text::timestamptz
    `;
  const others = await selectDeliveries(
    sql,
    c.get("tenantId"),
    sql`and d.event_id = ${row.event_id} and d.id <> ${id}`,
    50,
  );
  return c.json(
    {
      ...toResponse(row),
      attempts: attempts.map(toAttemptResponse),
      request_body: event
        ? webhookBody({ type: event.type, createdAt: event.created_at, payload: event.payload })
        : null,
      other_deliveries: others.map(toResponse),
    },
    200,
  );
});

// Takes the delivery out of the queue and marks it cancelled, in one statement. If it's being
// sent right now, that send still finishes, but its outcome finds no queue row, so it's recorded
// as stale and the delivery stays cancelled.
deliveries.openapi(cancelDelivery, async (c) => {
  const { id } = c.req.valid("param");
  const sql = c.get("sql");
  const tenantId = c.get("tenantId");
  const [row] = await sql<{ id: string; finished_at: Date }[]>`
      with dequeued as (
        delete from delivery_queue q
        using deliveries d
        where q.delivery_id = ${id}
          and d.id = q.delivery_id and d.created_at = q.delivery_created_at
          and d.tenant_id = ${tenantId} and d.state = 'pending'
        returning q.delivery_id, q.delivery_created_at
      )
      update deliveries d
      set state = 'cancelled', finished_at = now()
      from dequeued
      where d.id = dequeued.delivery_id and d.created_at = dequeued.delivery_created_at
      returning d.id, d.finished_at
    `;
  if (!row) {
    const [existing] = await selectDeliveries(sql, tenantId, sql`and d.id = ${id}`, 1);
    if (!existing) {
      throw new ApiError(404, "not_found", "Delivery not found");
    }
    throw new ApiError(
      409,
      "delivery_not_pending",
      `Only a pending delivery can be cancelled; this one is ${existing.state}`,
    );
  }
  return c.json(
    { id: row.id, state: "cancelled", finished_at: row.finished_at.toISOString() },
    200,
  );
});

// The tenant's deliveries that match condition (which starts with "and"), newest first, at most
// limit of them. A pending delivery's queue row says when it's next due, and whether a call holds
// it right now (then next_attempt_at is when that claim's lease runs out). A parked row
// ('infinity': its endpoint is disabled or paused) has no time it's due, so it shows as null.
function selectDeliveries(sql: Sql, tenantId: string, condition: Fragment, limit: number) {
  return sql<DeliveryRow[]>`
      select d.id, d.event_id, d.event_created_at::text as event_created_at, e.type as event_type,
        d.endpoint_id,
        ep.description as endpoint_description, ep.url as endpoint_url,
        d.state, d.attempt_count, d.throttled_count,
        d.failure_reason, d.redelivered_from, d.resolution, d.resolved_at,
        nullif(q.next_attempt_at, 'infinity') as next_attempt_at,
        q.claim_token is not null as in_flight, d.created_at, d.finished_at,
        d.created_at::text as position,
        last.response_status as last_status, last.error_kind as last_error_kind
      from deliveries d
      left join delivery_queue q on q.delivery_id = d.id
      left join events e on e.id = d.event_id and e.created_at = d.event_created_at
      left join endpoints ep on ep.id = d.endpoint_id
      ${joinLastAttempt(sql)}
      where d.tenant_id = ${tenantId}
      ${condition}
      order by d.created_at desc, d.id desc
      limit ${limit}
      `;
}

// A condition on "last", the attempt selectDeliveries joins: "4xx" is a status from 400 to 499;
// "timeout" and "conn_refused" are the error recorded when no response came back.
function lastResponseIs(sql: Sql, response: ResponseFilter): Fragment {
  if (response === "timeout" || response === "conn_refused") {
    return sql`and last.error_kind = ${response}`;
  }
  const lowest = Number(response[0]) * 100;
  return sql`and last.response_status >= ${lowest} and last.response_status < ${lowest + 100}`;
}

function toResponse(row: DeliveryRow) {
  return {
    id: row.id,
    event_id: row.event_id,
    event_type: row.event_type,
    endpoint_id: row.endpoint_id,
    endpoint_description: row.endpoint_description,
    endpoint_url: row.endpoint_url,
    state: row.state,
    last_status: row.last_status,
    last_error_kind: row.last_error_kind,
    attempt_count: row.attempt_count,
    throttled_count: row.throttled_count,
    failure_reason: row.failure_reason,
    redelivered_from: row.redelivered_from,
    resolution: row.resolution,
    resolved_at: row.resolved_at?.toISOString() ?? null,
    next_attempt_at: row.next_attempt_at?.toISOString() ?? null,
    in_flight: row.in_flight,
    created_at: row.created_at.toISOString(),
    finished_at: row.finished_at?.toISOString() ?? null,
  };
}

function toAttemptResponse(row: AttemptRow) {
  return {
    attempt_number: row.attempt_number,
    signed_timestamp: Number(row.signed_timestamp),
    outcome: row.outcome,
    response_status: row.response_status,
    response_body: row.response_body_truncated,
    error_kind: row.error_kind,
    latency_ms: row.latency_ms,
    stale: row.stale,
    started_at: row.started_at.toISOString(),
    finished_at: row.finished_at?.toISOString() ?? null,
  };
}
