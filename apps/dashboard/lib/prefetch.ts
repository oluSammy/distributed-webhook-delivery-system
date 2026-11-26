import "server-only";
import type { QueryClient } from "@tanstack/react-query";
import { cache } from "react";
import { apiGet } from "./api";
import { meQuery } from "./queries";
import { makeQueryClient } from "./query-client";

// One QueryClient per request, shared by every server component in it: the layout and the page
// asking for the same data make one API call. cache() is per request, so one person's data never
// reaches another's page.
export const getRequestQueryClient: () => QueryClient = cache(makeQueryClient);

// A definition from lib/queries.ts; T, the data, comes from its queryFn.
type Definition<T> = {
  queryKey: readonly unknown[];
  path: string;
  queryFn?: (...args: never[]) => T | Promise<T>;
};

// Fetches a query on the server, as the signed-in person (apiGet sends the session cookie), into
// the request's client, and returns its data. Unlike prefetchQuery, it throws: apiGet's notFound(),
// its redirect to sign in, and its time limit go through just as they did before React Query.
export function prefetch<T>(definition: Definition<T>): Promise<T> {
  return getRequestQueryClient().fetchQuery({
    queryKey: definition.queryKey,
    queryFn: () => apiGet<T>(definition.path),
  });
}

// The signed-in person, through the request's client, so /api/me is asked once per request
// however many server components want it.
export function getMe() {
  return prefetch(meQuery());
}
