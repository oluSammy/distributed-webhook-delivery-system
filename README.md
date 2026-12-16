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
| `pnpm smoke` | One event end to end against a running system |
| `pnpm chaos` | Kills a Delivery Worker mid-batch
| `pnpm invariant` | 10,000 events through a receiver that fails 30% of the time. 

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
