import "server-only";
import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getRequestQueryClient } from "@/lib/prefetch";

// Hands what the server fetched to the client components inside: they find it already in their
// QueryClient, so they show it at once instead of fetching again.
export function Hydrate({ children }: { children: ReactNode }) {
  return (
    <HydrationBoundary state={dehydrate(getRequestQueryClient())}>{children}</HydrationBoundary>
  );
}
