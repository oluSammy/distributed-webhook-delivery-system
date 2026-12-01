# Architecture

Diagrams of the webhook delivery system, in Mermaid (GitHub renders them). The detail behind each
part is in `walkthrough2.md`. The API itself is described at `/docs` and `/openapi.json` on the
API Worker, with a guide in `docs/api.md`.

## 1. The system

```mermaid
flowchart LR
  subgraph Outside["Outside"]
    Client["Tenant's code<br/>(API key)"]
    Browser["Browser<br/>(session cookie)"]
    GitHub["GitHub OAuth"]
    Receivers["Receivers<br/>(tenants' endpoints)"]
    Prom["Prometheus<br/>(metrics key)"]
  end

  subgraph Vercel["Vercel"]
    Dashboard["Dashboard<br/>Next.js 16 + React Query"]
  end

  subgraph CF["Cloudflare"]
    API["API Worker<br/>wds-api<br/>events, dashboard API, auth,<br/>/admin, /metrics"]
    Cron(["Cron */15<br/>maintenance"])
    Dispatcher["Dispatcher DO<br/>shard-0<br/>one alarm"]
    Creator["Creator Worker<br/>createBatch()"]
    Delivery["Delivery Worker<br/>runBatch(shard) x6"]
    Limiter["Limiter DOs<br/>one per endpoint"]
    Hyperdrive[("Hyperdrive<br/>connection pool")]
  end

  PG[("Postgres<br/>(Neon)<br/>the queue and the history")]

  Client -- "POST /api/events" --> API
  Browser --> Dashboard
  Dashboard -- "/api/* rewrite;<br/>server components call API_URL" --> API
  API <-- "sign in" --> GitHub
  Prom -- "GET /metrics" --> API

  Cron --> API
  API -- "wake()<br/>DISPATCHER" --> Dispatcher
  Dispatcher -- "createBatch()<br/>CREATOR" --> Creator
  Dispatcher -- "runBatch(shard)<br/>DELIVERY" --> Delivery
  Delivery -- "acquire / release<br/>LIMITER" --> Limiter
  API -- "health()<br/>LIMITER" --> Limiter
  Delivery -- "signed POST" --> Receivers

  API --> Hyperdrive
  Dispatcher --> Hyperdrive
  Creator --> Hyperdrive
  Delivery --> Hyperdrive
  Hyperdrive --> PG
```

Bindings, in capitals on the arrows:
- `DISPATCHER` and `LIMITER` are Durable Object bindings;
- `CREATOR` and `DELIVERY` are service bindings (RPC);
- `HYPERDRIVE` is the database pool.

Creator, Delivery and the Dispatcher have no public URL.

## 2. One event, from arrival to delivery

```mermaid
sequenceDiagram
  autonumber
  participant C as Tenant's code
  participant A as API Worker
  participant DB as Postgres
  participant D as Dispatcher DO
  participant CR as Creator
  participant DL as Delivery
  participant L as Limiter DO (endpoint)
  participant R as Receiver

  C->>A: POST /api/events (Idempotency-Key?)
  A->>DB: check type, count usage, claim key,<br/>insert event, mark tenant waiting
  A-->>C: 202 (Idempotent-Replayed on a repeat)
  A-)D: wake() via waitUntil
  D->>D: createWanted = true, alarm = now

  Note over D: alarm() tick
  D->>CR: createBatch()
  CR->>DB: 10 tenants, 20 events in turns:<br/>match subscriptions, insert deliveries<br/>and queue rows, mark events done
  D->>DB: probe job: make one parked delivery due<br/>per disabled endpoint whose probe time came
  D->>DL: runBatch(0..5), in parallel
  DL->>DB: claim 10 due rows (claim token, 90 s lease)
  DL->>L: acquire(limits, lease)
  L-->>DL: go + slot / wait until retryAt (park?)
  DL->>R: POST, signed (webhook-id, -timestamp, -signature)
  R-->>DL: 2xx / 429 / 4xx / 5xx / timeout
  DL->>DB: record the attempt and the next step<br/>(only if the claim token is still ours)
  DL->>L: release(slot, result)
  L-->>DL: breaker tripped / closed / reopened?
  DL->>DB: record a breaker change, give back unsent claims
  D->>DB: earliest due row
  D->>D: next alarm: now, at that time, or sleep
```

## 3. Where a delivery is in its life

```mermaid
stateDiagram-v2
  [*] --> Due: created (endpoint active)
  [*] --> Parked: created (endpoint paused or disabled)

  state "pending" as Pending {
    Due --> Claimed: claimed (lease 90 s)
    Claimed --> Due: limiter says wait / lease ran out
    Claimed --> Waiting: failed or throttled, retry later
    Waiting --> Due: next_attempt_at reached
    Claimed --> Parked: paused, or breaker open
    Parked --> Due: resumed, breaker closed, or chosen as the probe
  }

  Claimed --> succeeded: 2xx
  Claimed --> dead: 4xx, max attempts, max age, URL not allowed
  Pending --> cancelled: cancelled, or endpoint deleted

  dead --> redelivered: Redeliver (a new delivery)
  dead --> discarded: Discard
  succeeded --> [*]
  cancelled --> [*]
```

`pending` deliveries have a row in `delivery_queue`:
- **due:** `next_attempt_at` is now or past;
- **waiting:** it's in the future;
- **parked:** it's `infinity`.

Every other state lives only in `deliveries`. A dead delivery with no resolution yet is in the
dead-letter queue.

## 4. The circuit breaker (inside each Limiter)

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: >90% of the last 50 attempts in 10 min failed (at least 20)
  Open --> HalfOpen: acquire() at or after probeAt lets one delivery through
  HalfOpen --> Closed: the probe succeeded (or was throttled)
  HalfOpen --> Open: the probe failed, wait doubles (1 min up to 30 min)
  HalfOpen --> HalfOpen: the probe's lease ran out with no result, a new probe
```

- **Trip:** the endpoint becomes `disabled`, its deliveries are parked, and an owner notification is
  written.
- **Close:** it becomes `active`, everything parked is due now, and a notification is written.

## 5. The data

```mermaid
erDiagram
  tenants ||--o{ memberships : has
  users ||--o{ memberships : has
  memberships ||--o{ sessions : "signed in as"
  tenants ||--o{ api_keys : owns
  tenants ||--o{ event_types : registers
  tenants ||--o{ endpoints : owns
  endpoints ||--o{ endpoint_subscriptions : "subscribes with"
  endpoints ||--o{ endpoint_secrets : "signs with"
  tenants ||--o{ events : sends
  tenants ||--o{ idempotency_keys : uses
  idempotency_keys }o--|| events : "points at"
  events ||--o{ deliveries : "one per endpoint"
  endpoints ||--o{ deliveries : receives
  deliveries ||--o{ delivery_attempts : "one per try"
  deliveries ||--o{ dead_delivery_attempts : "archived tries"
  deliveries ||--o| delivery_queue : "while pending"
  tenants ||--o| tenants_with_events : "has waiting events"
  tenants ||--o| tenants_with_work : "has queued deliveries"
  tenants ||--o{ tenant_daily_usage : "counted per day"
  endpoints ||--o{ notifications : "breaker changes"
```

`global_settings` (one row: pause everything) stands alone.

How long rows are kept, with partitions in **bold**:
- **events:** 33 days;
- **deliveries:** 30 days;
- **delivery_attempts:** 7 days;
- `dead_delivery_attempts` and `tenant_daily_usage`: about 30 days;
- `idempotency_keys`: 24 h.

The maintenance cron does all of it, and creates the partitions 7 days ahead.
