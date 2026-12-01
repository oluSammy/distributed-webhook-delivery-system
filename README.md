# Webhook Delivery System

A multi-tenant webhook service on Cloudflare Workers, with Postgres as the queue. Your code sends one
event. The service delivers it as a signed HTTP POST to every endpoint that subscribed, retries what
fails, and keeps a record of every attempt.

[![CI](https://github.com/oluSammy/distributed-webhook-delivery-system/actions/workflows/ci.yml/badge.svg)](https://github.com/oluSammy/distributed-webhook-delivery-system/actions/workflows/ci.yml)

| | |
|---|---|
| Dashboard | https://webhooks.olumorin.dev (sign in with GitHub) |
| API | https://wds-api.olumorinsammy.workers.dev |
| API reference | https://wds-api.olumorinsammy.workers.dev/docs ([OpenAPI JSON](https://wds-api.olumorinsammy.workers.dev/openapi.json)) |
| More diagrams | [architecture.md](architecture.md) (sequence, breaker states, data model) |

![The dashboard's Overview page](.github/readme/overview.png)

---

## The problem

Sending one HTTP request is easy. Sending millions of them to other people's servers, and getting each
one there, is not:

- Receivers go down, time out, answer `500`, or answer `429` because you're too fast.
- Retrying in a tight loop makes a struggling receiver worse. Never retrying loses data.
- One customer with a burst of 100,000 events shouldn't make every other customer wait.
- A receiver has to be able to prove a request came from you and not from an attacker.
- When something fails, someone needs to see why and send it again.

**What it does about it**

- Accepts an event in one request and answers `202` at once. Delivery happens in the background.
- Gives every endpoint its own rate limit, concurrency limit and circuit breaker.
- Retries with exponential backoff and jitter, and follows the receiver's `Retry-After`.
- Shares work fairly between tenants, so a big backlog doesn't hold up a small one.
- Signs every request (Standard Webhooks, HMAC-SHA256). Deliveries that give up go to a dead-letter
  queue, where you can redeliver them with one click.

---

## Architecture

```mermaid
flowchart LR
  Tenant["Tenant's code<br/>(API key)"]
  Browser["Browser"] --> Dashboard["Dashboard<br/>Next.js on Vercel"]
  Receiver(["Receiver<br/>tenant's endpoint"])

  subgraph CF["Cloudflare"]
    API["API Worker<br/>wds-api"]
    Cron(["Cron, every 15 min<br/>maintenance"])
    Dispatcher["Dispatcher<br/>Durable Object<br/>one alarm"]
    Creator["Creator Worker<br/>creates deliveries"]
    Delivery["Delivery Worker<br/>claims, signs, sends"]
    Limiter["Limiter<br/>Durable Object<br/>one per endpoint"]
    Hyperdrive[("Hyperdrive<br/>connection pool")]
  end

  PG[("Postgres on Neon<br/>queue + history")]

  Tenant -- "POST /api/events" --> API
  API -- "202" --> Tenant
  Dashboard -- "/api/*" --> API
  Cron --> API
  API -- "wake()" --> Dispatcher
  Dispatcher -- "createBatch()" --> Creator
  Dispatcher -- "runBatch(shard)" --> Delivery
  Delivery -- "acquire / release" --> Limiter
  Delivery -- "signed POST" --> Receiver
  Receiver -- "2xx / 429 / 5xx / timeout" --> Delivery

  API --> Hyperdrive
  Dispatcher --> Hyperdrive
  Creator --> Hyperdrive
  Delivery --> Hyperdrive
  Hyperdrive --> PG
```

| Part | Runs as | Job |
|---|---|---|
| API Worker (`apps/api`) | Worker, public | Events, endpoints, deliveries, the DLQ, auth, `/admin`, `/metrics`, `/docs`. Runs the maintenance cron. |
| Dispatcher (`apps/dispatcher`) | Durable Object, one instance | Decides when work happens. It sleeps on an alarm until something is due. |
| Creator Worker (`apps/creator`) | Worker, service binding only | Matches new events to subscriptions and inserts one delivery per endpoint. |
| Delivery Worker (`apps/delivery`) | Worker, service binding only | Claims due deliveries, signs them, sends them and records each result. |
| Limiter (`apps/limiter`) | Durable Object, one per endpoint | Rate limit, concurrency limit and circuit breaker for that endpoint. |
| Dashboard (`apps/dashboard`) | Next.js 16 on Vercel | The UI. `/api/*` goes through to the API Worker. |
| Postgres (Neon), via Hyperdrive | | The only store: the queue and the history. |

Only the API Worker has a public URL. The other Workers are reached through bindings.

### One event, start to finish

1. Your code sends `POST /api/events` with `{"type":"order.paid","payload":{...}}`. The API Worker
   saves it, marks the tenant as having waiting events, and answers `202`.
2. In the same request it calls `wake()` on the Dispatcher, which sets its alarm to now.
3. On the alarm, the Dispatcher calls the Creator Worker. The Creator takes up to 10 tenants in turns,
   finds the endpoints subscribed to `order.paid`, and inserts a row in `deliveries` and one in
   `delivery_queue` for each.
4. The Dispatcher then calls the Delivery Worker, 1 to 6 calls in parallel. Each call claims 10 due rows.
5. Before each send, the Delivery Worker asks that endpoint's Limiter for a slot. The answer is "go",
   "wait until X", or "park it" (breaker open).
6. It sends the signed POST and records the attempt. Then it schedules the next step, which is
   succeeded, retry at time T, or dead.
7. It calls `release()` on the Limiter, which may trip or close the breaker.
8. The Dispatcher reads the earliest due row and sets its next alarm for that time. When nothing is
   due, it sleeps.

### Where a delivery is in its life

```mermaid
stateDiagram-v2
  [*] --> Due: created
  [*] --> Parked: created, endpoint paused or disabled
  Due --> Claimed: claimed, 90 s lease
  Claimed --> Due: lease ran out
  Claimed --> Waiting: failed or throttled
  Waiting --> Due: next_attempt_at reached
  Claimed --> Parked: paused, or breaker open
  Parked --> Due: resumed, breaker closed, or picked as the probe
  Claimed --> succeeded: 2xx
  Claimed --> dead: 4xx, max attempts, max age
  dead --> redelivered: redeliver
  dead --> discarded: discard
```

---

## Technical features

**Postgres is the queue.** Pending deliveries have a row in a narrow `delivery_queue` table, apart
from the wide `deliveries` history. A claim is `FOR UPDATE SKIP LOCKED` plus a random claim token and
a 90-second lease. A Worker that dies mid-send loses its lease, and another one picks the row up. A
late writer whose token no longer matches can't overwrite the result. Keeping the queue in its own
table keeps it small. In a 3-minute churn test it stayed at 18 to 23 MB, while a single combined table
grew to 178 MB and kept growing.

**Why not Cloudflare Queues.** A plain queue serves messages in arrival order, can't hold one
indefinitely (pause, open breaker), can't cancel a message, and would be a second system to keep in
step with Postgres. Here the delivery and its queue row are written in one transaction, so a crash
can't separate them.

**No polling.** The Dispatcher is one Durable Object with one alarm. New events wake it straight away,
and otherwise it sleeps until the earliest `next_attempt_at`. In local tests the median time from
"event stored" to "first send" was 40 to 55 ms. If a wake-up is lost, the 15-minute cron catches it.

**Fair between tenants.** Deliveries are created and claimed in turns across tenants
(`tenants_with_events`, `tenants_with_work`), not oldest first. During tenant A's 10,000-event burst,
tenant B's lag went from a p95 of 32 s before this change to 199 ms after it.

**One Limiter per endpoint.** A Durable Object per endpoint holds its token bucket (default 50 a
second), its concurrency slots (default 5) and its circuit breaker. The breaker opens when more than
90% of the last 50 attempts in 10 minutes failed, with at least 20 attempts. The endpoint is then
marked `disabled` and its deliveries are parked at no cost. A single probe is let through after 1 min,
then 2, 4 and so on up to 30 min. The first probe that succeeds turns the endpoint back on.

**Retries that follow the receiver.**

| Receiver answers | Result |
|---|---|
| `2xx` | succeeded |
| `429`, or `503` with `Retry-After` | throttled: wait, following `Retry-After` within the policy's limits. Not counted as a failure. |
| `408`, `5xx`, `3xx`, timeout, connection error | failure: retry with full-jitter exponential backoff |
| other `4xx` (`410` recorded as `gone`) | dead straight away |

Each tenant sets its own retry policy. The defaults are a 30 s base, a 2 h cap, 10 attempts and a
72 h maximum age.

**At-least-once, signed.** Every request carries `webhook-id`, `webhook-timestamp` and
`webhook-signature` (HMAC-SHA256 over `id.timestamp.body`, [Standard Webhooks](https://www.standardwebhooks.com/)).
`webhook-id` doesn't change between retries, so receivers can drop duplicates. When you rotate a
secret, requests carry both signatures for 24 hours.

**Safe ingest.** An `Idempotency-Key` makes a retried `POST /api/events` return the first event
instead of creating a second one. Each tenant has a daily event limit, and every `202` reports it in
`RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`. Bodies are capped at 256 KB and
batches at 500 events.

**Security.**
- **SSRF:** endpoint URLs that resolve to private, loopback, link-local (including cloud metadata)
  or reserved addresses are refused. The check runs when the endpoint is saved and again before every
  send.
- **Secrets at rest:** signing secrets are stored encrypted with AES-GCM under a master key.
- **Keys:** API keys are stored only as hashes.
- **Sessions:** a session can only change something when the request comes from the dashboard's own
  origin. Owner-only actions, such as creating keys, can't be done with an API key at all.

**Retention by partition.** `events`, `deliveries` and `delivery_attempts` are partitioned by time.
The cron drops old partitions (attempts after 7 days, deliveries after 30, events after 33) and
creates new ones 7 days ahead. No large `DELETE` runs.

**API docs come from the code.** Every route is a `@hono/zod-openapi` definition, so the request
validation, the [OpenAPI 3.1 spec](https://wds-api.olumorinsammy.workers.dev/openapi.json) and the
[reference page](https://wds-api.olumorinsammy.workers.dev/docs) come from the same source.

---

## Product features

- **Sign in with GitHub.** A workspace is created on first sign-in. Guided onboarding walks you to
  your first delivered webhook.
- **Endpoints.** Each one has a URL, subscriptions (`order.paid`, `order.*` or `*`), a rate limit and
  a concurrency limit. You can send a test event, pause and resume it, rotate its secret, or delete it.
- **Health per endpoint.** Success rate, breaker state and what its Limiter currently sees.
- **Delivery timeline.** Every attempt with its status, time taken and response. The page also shows
  the exact headers and body that were sent.
- **Dead-letter queue.** Filter by reason, endpoint or event type, then redeliver or discard one at a
  time or in bulk.
- **Replay.** Re-send past events (up to 33 days back) to one endpoint, for example after fixing a bug
  in your receiver.
- **Search by id.** Paste any event, delivery or endpoint id to open it.
- **Settings.** API keys (named, revocable, shown once), the retry policy, workspace name, and usage
  against the daily limit.
- **Overview.** Events, deliveries, failures, DLQ size and success rate over 1 h, 24 h or 7 d.

| Endpoints | One endpoint |
|---|---|
| ![Endpoints list](.github/readme/endpoints.png) | ![An endpoint's page](.github/readme/endpoint.png) |

| A delivery: two failures, then success | Dead-letter queue |
|---|---|
| ![Delivery attempt timeline](.github/readme/delivery.png) | ![Dead-letter queue](.github/readme/dlq.png) |

---

## Send your first webhook

Make an API key in the dashboard (Settings, API keys). Then:

```bash
API=https://wds-api.olumorinsammy.workers.dev
KEY=<your key>

# 1. Register the event type
curl -X POST $API/api/event-types -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -d '{"name":"order.paid"}'

# 2. Add an endpoint. Keep signing_secret from the response; it's shown only once.
curl -X POST $API/api/endpoints -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/webhooks","subscriptions":["order.paid"]}'

# 3. Send an event
curl -X POST $API/api/events -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" -H "Idempotency-Key: order-1042-paid" \
  -d '{"type":"order.paid","payload":{"order_id":1042,"amount":4999}}'

# 4. See what happened
curl "$API/api/deliveries?limit=5" -H "Authorization: Bearer $KEY"
```

### Verify a webhook on the receiving side

```ts
async function verify(req: Request, secret: string): Promise<boolean> {
  const id = req.headers.get("webhook-id")!;
  const ts = req.headers.get("webhook-timestamp")!;
  const body = await req.text(); // the raw body, unparsed
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // older than 5 min

  const raw = Uint8Array.from(atob(secret.slice("whsec_".length)), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const content = new TextEncoder().encode(`${id}.${ts}.${body}`);
  for (const part of req.headers.get("webhook-signature")!.split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const bytes = Uint8Array.from(atob(sig), (c) => c.charCodeAt(0));
    if (await crypto.subtle.verify("HMAC", key, bytes, content)) return true; // constant time
  }
  return false;
}
```

Answer `2xx` once you've stored the event. Return `429` with `Retry-After` if you want it slowed
down. A `4xx` other than `408` or `429` means "don't send this again".

---

## Run it locally

You need Node 24+, pnpm 10.29 and Docker.

```bash
pnpm install
cp .env.example .env                              # DATABASE_URL and MASTER_KEY_V1
cp apps/api/.dev.vars.example apps/api/.dev.vars  # likewise for delivery and test-consumer
pnpm migrate && pnpm seed                         # prints an operator key and a tenant API key
pnpm dev                                          # Postgres in Docker plus all five Workers
pnpm consumer                                     # a test receiver on :4000 (/ok, /hang, /500-then-200, /slow-drip, /redirect)
pnpm dashboard                                    # the dashboard on :3001
```

| What | Where |
|---|---|
| API Worker | http://localhost:8787 (reference at `/docs`) |
| Dashboard | http://localhost:3001 |
| Test consumer | http://localhost:4000 |
| Postgres | localhost:5433 |
| Grafana / Prometheus (`pnpm monitoring`) | http://localhost:3000, http://localhost:9090 |

---

## Testing

| Command | What it checks |
|---|---|
| `pnpm test` | Unit and integration tests (Vitest) against a real Postgres. CI runs them on every push with Postgres 18. |
| `pnpm lint`, `pnpm typecheck` | Biome and TypeScript |
| `pnpm smoke` | One event end to end against a running system, local or deployed |
| `pnpm chaos` | Kills a Delivery Worker mid-batch (the lease expires and the delivery completes) and restarts Postgres under load (no accepted event lost) |
| `pnpm invariant` | 10,000 events through a receiver that fails 30% of the time. SQL checks that every delivery ends in exactly one final state. |

---

## Performance

Measured on one laptop (Apple M4 Pro, all five Workers under one `wrangler dev`, Postgres 18 in
Docker behind PgBouncer). These numbers say where the design breaks and what fixed it. They aren't a
promise about production on free tiers.

| Question | Result |
|---|---|
| Single events accepted per second | 200/s, 0 failures, p99 380 ms |
| Events per second in batches of 100 | 1,000/s, 0 failures, p99 102 ms |
| Does ingest slow down when an event matches 1,000 endpoints? | No. Median 15 to 24 ms for 1, 100 or 1,000 |
| Event stored to first send | median 40 to 55 ms, p95 52 to 73 ms |
| Delivery throughput | 111 to 127 deliveries/s |
| Tenant B's lag during tenant A's 10k burst | median 70 ms, p95 199 ms (p95 32 s before the fairness fix) |
| Same, with 1,000,000 of A's deliveries queued | median 94 ms, p95 299 ms (median 2.2 s before an index fix) |
| Queue table size after 3 min at 2,000 rows/s | split queue 18 to 23 MB and flat; one table 178 MB and growing |

Scripts: [`bench/ingest.js`](bench/ingest.js) (k6), plus `pnpm bench:matching`, `bench:dispatch`,
`bench:fairness`, `bench:backlog` and `bench:bloat`.

---

## Observability

- `GET /metrics` serves Prometheus text: queue rows by status (due, scheduled, claimed, stale,
  parked), the oldest due delivery's wait, events still waiting for their deliveries, DLQ size,
  endpoints by state, recent attempt outcomes, and pause flags. It needs a metrics key.
- `pnpm monitoring` starts Prometheus and a provisioned Grafana dashboard
  ([`monitoring/grafana/dashboards/webhooks.json`](monitoring/grafana/dashboards/webhooks.json)).
- `GET /healthz` checks that the Worker is up. `GET /readyz` also checks that it can reach Postgres.

---

## Tech stack

| Layer | Choice |
|---|---|
| Compute | Cloudflare Workers, Durable Objects (Dispatcher, Limiter), Cron Triggers |
| Database | Postgres 18 on Neon, through Cloudflare Hyperdrive. `postgres.js`, `node-pg-migrate` |
| API | Hono, `@hono/zod-openapi`, Zod 4, Scalar for `/docs` |
| Dashboard | Next.js 16, React 19, TanStack React Query, on Vercel |
| Tooling | TypeScript, pnpm workspaces, Biome, Vitest, k6, GitHub Actions |

## Project layout

```
apps/
  api/            API Worker: routes, auth, maintenance cron, /metrics, /docs
  dispatcher/     Dispatcher Durable Object: create job, probe job, deliver job, next alarm
  creator/        Creator Worker: matches events to subscriptions, creates deliveries
  delivery/       Delivery Worker: claim, limiter, sign, send, record
  limiter/        Limiter Durable Object: rate limit, concurrency, circuit breaker
  dashboard/      Next.js dashboard
  test-consumer/  A receiver with ok, hanging, fail-then-succeed, slow and redirect routes
packages/
  core/           Shared logic: signing, backoff, classify, SSRF checks, crypto
  db/             Migrations, seed, database client
tests/            Integration tests against Postgres
scripts/          Smoke, chaos, invariant and benchmark scripts, deploy
bench/            k6 ingest script
monitoring/       Prometheus and Grafana config
```

---

## Design decisions

- **Postgres over a broker.** One source of truth, one transaction per state change, and it's free.
  The cost is vacuum tuning and watching index choice under lopsided data. Both showed up in the
  benchmarks and both were fixed.
- **Sleep until due, not poll.** A Durable Object alarm plus a wake-up on ingest keeps the system idle
  at zero traffic. That matters on a free tier with a daily query budget.
- **At-least-once, not exactly-once.** A lost response after a successful send can cause a second
  send. A stable `webhook-id` lets receivers drop it. Exactly-once across the internet would need the
  receiver's help anyway.
- **A Limiter per endpoint, not per tenant.** One slow receiver shouldn't slow a tenant's healthy
  ones.
- **Parking with `next_attempt_at = 'infinity'`.** Paused and broken endpoints cost nothing while they
  wait, and resuming one is a single `UPDATE`.

## Limitations

- **Free-tier scale.** Throughput is bounded by Hyperdrive's and Neon's free quotas, not by the
  design. The numbers above are local.
- **Cold starts.** Neon suspends an idle database, so the first request after a quiet spell is slower.
- **SSRF.** The check resolves DNS before sending, but Workers can't pin the IP it resolved, so a
  DNS-rebinding attack between the check and the request isn't fully closed.
- **Encryption scope.** Signing secrets are encrypted. Event payloads are stored in plain form.
- **Lock-in.** Durable Objects, Hyperdrive and service bindings tie the backend to Cloudflare.
- **Not built yet:** email alerts to owners when an endpoint is disabled, an audit log, inviting
  teammates to a workspace, and tenant data export.

## License

No license yet. All rights reserved by the author,
[@oluSammy](https://github.com/oluSammy).
