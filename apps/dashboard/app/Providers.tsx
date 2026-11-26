"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getBrowserQueryClient } from "@/lib/query-client";

// React Query for every page. Not useState for the client: React may throw away a render that
// suspends, and the client must survive that (TanStack's App Router guide).
export function Providers({ children }: { children: ReactNode }) {
  const queryClient = getBrowserQueryClient();
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
