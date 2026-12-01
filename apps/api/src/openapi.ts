import { type OpenAPIHono, z } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { SESSION_COOKIE } from "./middleware/auth";
import type { AppEnv } from "./types";

// Every error the API sends has this shape: handleError (errors.ts) for thrown ApiErrors, and the
// router's defaultHook for a request that fails validation (that one adds details).
export const ErrorBody = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: "invalid_request" }),
      message: z.string().openapi({ example: "Request validation failed" }),
      details: z
        .array(z.object({ path: z.string(), message: z.string() }))
        .optional()
        .openapi({ description: "Only on invalid_request: which fields were wrong" }),
    }),
  })
  .openapi("Error");

// Spread into a route's responses so its errors are described too. "default" covers every status
// the route can fail with (400, 401, 403, 404, 409, 422, 429, 500); error.code says which case.
export const errorResponses = {
  default: {
    description: "An error. error.code says what went wrong.",
    content: { "application/json": { schema: ErrorBody } },
  },
};

// Routes that only an owner signed in to the dashboard can call (they run requireOwner): no API key.
export const ownerOnly = [{ Session: [] }];

// Adds the spec at /openapi.json and the reference page at /docs. Call it after every app.route():
// a child router's routes are copied into app's spec when app.route() runs.
export function describeApi(app: OpenAPIHono<AppEnv>): void {
  const registry = app.openAPIRegistry;

  registry.registerComponent("securitySchemes", "ApiKey", {
    type: "http",
    scheme: "bearer",
    description:
      "Authorization: Bearer <key>. A tenant key for /api, an operator key for /admin, a metrics or operator key for /metrics.",
  });
  registry.registerComponent("securitySchemes", "Session", {
    type: "apiKey",
    in: "cookie",
    name: SESSION_COOKIE,
    description:
      "Set by signing in with GitHub. Requests that change something must come from the dashboard (its Origin).",
  });

  registerPlainRoutes(app);

  app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: {
      title: "Webhook Delivery System API",
      version: "1",
      description:
        "Send events, manage endpoints and subscriptions, and follow every delivery. Each /api route takes a tenant API key or a dashboard session.",
    },
    security: [{ ApiKey: [] }, { Session: [] }],
    tags: [
      {
        name: "Events",
        description:
          "What the tenant's code sends. Each one is delivered to every subscribed endpoint.",
      },
      {
        name: "Endpoints",
        description: "Where webhooks go, what they subscribe to, and how they're doing.",
      },
      { name: "Deliveries", description: "One event going to one endpoint, with every attempt." },
      {
        name: "Dead-letter queue",
        description: "Deliveries that gave up, to redeliver or discard.",
      },
      { name: "Event types", description: "The types POST /api/events accepts." },
      { name: "Retry policy", description: "How failed deliveries are retried." },
      { name: "API keys", description: "Keys for the tenant's code. Owners, signed in, only." },
      { name: "Tenant", description: "The tenant, its usage and its numbers." },
      {
        name: "Dashboard",
        description: "Used by the dashboard: the signed-in person, getting started, finding an id.",
      },
      {
        name: "Sign in",
        description: "GitHub sign-in for the dashboard. Browser redirects, not JSON.",
      },
      { name: "Admin", description: "Operator key only." },
      { name: "Health", description: "For uptime checks and monitoring." },
    ],
  });

  app.get("/docs", Scalar({ url: "/openapi.json", pageTitle: "Webhook Delivery System API" }));
}

// Routes made with plain app.get or Hono, not createRoute, so the spec only knows them from here.
function registerPlainRoutes(app: OpenAPIHono<AppEnv>): void {
  const registry = app.openAPIRegistry;
  const open: never[] = []; // no key or session

  registry.registerPath({
    method: "get",
    path: "/api/auth/github",
    tags: ["Sign in"],
    summary: "Start signing in with GitHub",
    security: open,
    request: {
      query: z.object({
        next: z.string().optional().openapi({
          description: "A dashboard path to go to after signing in, like /deliveries",
        }),
      }),
    },
    responses: { 302: { description: "Redirects the browser to GitHub" } },
  });
  registry.registerPath({
    method: "get",
    path: "/api/auth/github/callback",
    tags: ["Sign in"],
    summary: "Where GitHub sends the browser back",
    description:
      "Checks the state cookie, starts a session (the session cookie, 30 days) and redirects to the dashboard. On failure it redirects to /sign-in?error=denied|state|github.",
    security: open,
    request: { query: z.object({ code: z.string().optional(), state: z.string().optional() }) },
    responses: { 302: { description: "Redirects the browser to the dashboard" } },
  });
  registry.registerPath({
    method: "post",
    path: "/api/auth/sign-out",
    tags: ["Sign in"],
    summary: "Sign out",
    description: "Ends the session and clears its cookie. Only from the dashboard (its Origin).",
    security: [{ Session: [] }],
    responses: { 204: { description: "Signed out" }, ...errorResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/healthz",
    tags: ["Health"],
    summary: "Is the Worker up",
    security: open,
    responses: {
      200: {
        description: "The Worker answers",
        content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } },
      },
    },
  });
  const Ready = z.object({ ok: z.boolean(), db: z.enum(["up", "down"]) });
  registry.registerPath({
    method: "get",
    path: "/readyz",
    tags: ["Health"],
    summary: "Can the Worker reach Postgres",
    security: open,
    responses: {
      200: { description: "Postgres answers", content: { "application/json": { schema: Ready } } },
      503: { description: "Postgres doesn't", content: { "application/json": { schema: Ready } } },
    },
  });
  registry.registerPath({
    method: "get",
    path: "/metrics",
    tags: ["Health"],
    summary: "Prometheus metrics",
    description:
      "Queue depth, deliveries by state, breaker states and more, in Prometheus text format.",
    security: [{ ApiKey: [] }],
    responses: {
      200: { description: "Metrics", content: { "text/plain": { schema: z.string() } } },
      ...errorResponses,
    },
  });
}
