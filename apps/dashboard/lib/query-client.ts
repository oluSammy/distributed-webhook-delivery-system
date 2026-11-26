import { environmentManager, QueryClient } from "@tanstack/react-query";
import { RequestError } from "./browser-api";

// One QueryClient's settings, the same in the browser and on the server:
// - staleTime: data fetched in the last 30 s is used as it is. With server rendering, above 0 also
//   keeps the browser from fetching again straight after the page arrives with the data.
// - no refetch when the window regains focus: every open tab doing so would use up the API
//   Worker's free-tier requests; pages that must stay fresh poll on purpose (refetchInterval).
// - one retry in the browser, but none for 401 (signed out: apiGetJson goes to sign-in) or 404.
export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failures, error) =>
          failures < 1 &&
          !(error instanceof RequestError && (error.status === 401 || error.status === 404)),
      },
    },
  });
}

let browserClient: QueryClient | undefined;

// The client for components in the browser (app/Providers.tsx). The browser keeps one for the
// whole visit, so what's fetched on one page is there on the next. While the server renders client
// components, a new one each time: it must never be shared between two people's requests. (Server
// components use their own, one per request: getRequestQueryClient in lib/prefetch.ts.)
export function getBrowserQueryClient(): QueryClient {
  if (environmentManager.isServer()) {
    return makeQueryClient();
  }
  browserClient ??= makeQueryClient();
  return browserClient;
}
