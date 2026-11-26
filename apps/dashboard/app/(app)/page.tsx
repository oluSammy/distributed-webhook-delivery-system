import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { TopBar } from "@/components/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch } from "@/lib/prefetch";
import {
  endpointsQuery,
  latestDiedQuery,
  onboardingQuery,
  statsQuery,
  usageQuery,
} from "@/lib/queries";
import { toRange } from "@/lib/stats";
import { OverviewView } from "./OverviewView";

export const metadata: Metadata = { title: "Overview · Webhooks" };

type SearchParams = Promise<{ range?: string }>;

export default function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <TopBar title="Overview" subtitle="Your webhooks at a glance" />
      <Suspense fallback={<LoadingOverview />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Prefetches everything Overview shows, at the same time, then hands it on. The dashboard's own
// address (for the curl example) is only known here, from the request.
async function Overview({ searchParams }: { searchParams: SearchParams }) {
  const range = toRange((await searchParams).range);
  await Promise.all([
    prefetch(statsQuery(range)),
    prefetch(endpointsQuery()),
    prefetch(latestDiedQuery()),
    prefetch(usageQuery()),
    prefetch(onboardingQuery()),
  ]);
  const requestHeaders = await headers();
  const origin = `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host")}`;
  return (
    <Hydrate>
      <OverviewView range={range} origin={origin} />
    </Hydrate>
  );
}

function LoadingOverview() {
  return (
    <section aria-busy="true" aria-label="Loading overview" className="flex flex-col gap-5">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-80 w-full rounded-card" />
    </section>
  );
}
