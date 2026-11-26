import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { Me } from "./api";
import { apiGetJson } from "./browser-api";
import {
  type DeliveryDetail,
  type DeliveryFilters,
  type DeliveryPage,
  deliveriesPath,
} from "./deliveries";
import { type DeadPage, type DlqCounts, dlqPath } from "./dlq";
import type { Endpoint, EndpointHealth } from "./endpoints";
import type { EventType } from "./event-types";
import { type EventDetail, type EventPage, eventsPath } from "./events";
import type { ApiKey } from "./keys";
import type { Onboarding } from "./onboarding";
import type { RetryPolicy } from "./retry-policy";
import type { Range, Stats } from "./stats";
import type { Usage } from "./usage";

// Every read from the API, as a React Query definition: its key, the API address, and how the
// browser fetches it. Server components prefetch the same definitions through lib/prefetch.ts,
// which fetches path with the session cookie instead. A definition is added here when a page
// first reads it.
function defineQuery<T>(queryKey: readonly unknown[], path: string) {
  return { ...queryOptions({ queryKey, queryFn: () => apiGetJson<T>(path) }), path };
}

// A list read a page at a time: each page's next_cursor asks for the next ("Load more"). path is
// the first page's address, which the server prefetches.
function defineList<T extends { next_cursor: string | null }>(
  queryKey: readonly unknown[],
  pathFor: (cursor?: string) => string,
) {
  return {
    ...infiniteQueryOptions({
      queryKey,
      queryFn: ({ pageParam }) => apiGetJson<T>(pathFor(pageParam ?? undefined)),
      initialPageParam: null as string | null,
      getNextPageParam: (last: T) => last.next_cursor,
    }),
    path: pathFor(),
  };
}

export const meQuery = () => defineQuery<Me>(["me"], "/api/me");
export const endpointsQuery = () =>
  defineQuery<{ endpoints: Endpoint[] }>(["endpoints"], "/api/endpoints");
export const dlqCountsQuery = () => defineQuery<DlqCounts>(["dlq", "counts"], "/api/dlq/counts");
export const usageQuery = () => defineQuery<Usage>(["usage"], "/api/usage");
export const endpointQuery = (id: string) =>
  defineQuery<Endpoint>(["endpoints", id], `/api/endpoints/${id}`);
// What the endpoint's limiter knows right now (live): rate, slots, breaker, throttling.
export const endpointHealthQuery = (id: string) =>
  defineQuery<EndpointHealth>(["endpoints", id, "health"], `/api/endpoints/${id}/health`);
// An endpoint's newest 10 deliveries; under "deliveries", so a delivery changing refreshes it.
export const endpointRecentQuery = (id: string) =>
  defineQuery<DeliveryPage>(
    ["deliveries", "recent", id],
    `/api/deliveries?endpoint_id=${id}&limit=10`,
  );
export const deliveryQuery = (id: string) =>
  defineQuery<DeliveryDetail>(["deliveries", id], `/api/deliveries/${id}`);
export const retryPolicyQuery = () =>
  defineQuery<RetryPolicy>(["retry-policy"], "/api/retry-policy");
export const eventTypesQuery = () =>
  defineQuery<{ event_types: EventType[] }>(["event-types"], "/api/event-types");

// The lists, with their filters in the key: each filter has its own cached list.
export const deliveriesQuery = (filters: DeliveryFilters) =>
  defineList<DeliveryPage>(["deliveries", "list", filters], (cursor) =>
    deliveriesPath(filters, cursor),
  );
export const eventsQuery = (type: string | null) =>
  defineList<EventPage>(["events", "list", type], (cursor) => eventsPath(type, cursor));
export const dlqQuery = (reason: string | null) =>
  defineList<DeadPage>(["dlq", "list", reason], (cursor) => dlqPath(reason, cursor));

// Overview's numbers and chart for a range, the latest deliveries that died, and how far the
// workspace is through getting started.
export const statsQuery = (range: Range) =>
  defineQuery<Stats>(["stats", range], `/api/stats?range=${range}`);
export const latestDiedQuery = () =>
  defineQuery<DeliveryPage>(["deliveries", "died"], "/api/deliveries?state=dead&limit=5");
export const onboardingQuery = () => defineQuery<Onboarding>(["onboarding"], "/api/onboarding");

// What an id is in this workspace: an endpoint, a delivery or an event (404 when none).
export type Found = { kind: "endpoint" | "delivery" | "event"; id: string };
export const lookupQuery = (id: string) => defineQuery<Found>(["lookup", id], `/api/lookup/${id}`);

// One event, and its deliveries (one per endpoint it matched); under "deliveries", so a delivery
// changing refreshes them.
export const eventQuery = (id: string) =>
  defineQuery<EventDetail>(["events", id], `/api/events/${id}`);
export const eventDeliveriesQuery = (id: string) =>
  defineQuery<DeliveryPage>(
    ["deliveries", "event", id],
    `/api/deliveries?event_id=${id}&limit=100`,
  );

// The workspace's API keys (their prefixes, names and when they were last used).
export const keysQuery = () => defineQuery<{ keys: ApiKey[] }>(["keys"], "/api/keys");
