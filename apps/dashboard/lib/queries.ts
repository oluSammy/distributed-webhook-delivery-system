import { queryOptions } from "@tanstack/react-query";
import type { Me } from "./api";
import { apiGetJson } from "./browser-api";
import type { DeliveryDetail } from "./deliveries";
import type { DlqCounts } from "./dlq";
import type { Endpoint } from "./endpoints";
import type { RetryPolicy } from "./retry-policy";
import type { Usage } from "./usage";

// Every read from the API, as a React Query definition: its key, the API address, and how the
// browser fetches it. Server components prefetch the same definitions through lib/prefetch.ts,
// which fetches path with the session cookie instead. A definition is added here when a page
// first reads it.
function defineQuery<T>(queryKey: readonly unknown[], path: string) {
  return { ...queryOptions({ queryKey, queryFn: () => apiGetJson<T>(path) }), path };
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
