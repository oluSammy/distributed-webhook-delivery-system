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
import type { Endpoint } from "./endpoints";
import type { EventType } from "./event-types";
import { type EventPage, eventsPath } from "./events";
import type { RetryPolicy } from "./retry-policy";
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
