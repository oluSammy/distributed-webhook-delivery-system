import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { TopBar } from "@/components/TopBar";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { toFilters } from "@/lib/deliveries";
import { prefetchList } from "@/lib/prefetch";
import { deliveriesQuery } from "@/lib/queries";
import { ActiveFilters, DeliveryList } from "./DeliveryList";
// import { DeliverySearch } from "./DeliverySearch";
import { ResponseFilter } from "./ResponseFilter";
import { StateFilter } from "./StateFilter";

export const metadata: Metadata = { title: "Deliveries · Webhooks" };

type SearchParams = Promise<{
  state?: string;
  response?: string;
  endpoint_id?: string;
  event_id?: string;
}>;

export default function DeliveriesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <TopBar
        title="Deliveries"
        subtitle="One event going to one endpoint · newest first"
        // search={<DeliverySearch />}
      />
      {/* The list depends on who's signed in and on the filters in the address, so it streams in
          per request; the grey rows show meanwhile. */}
      <Suspense fallback={<LoadingDeliveries />}>
        <Deliveries searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Prefetches the first page for the filters in the address, then hands it to the list. The
// filters' chips and the empty state come from the same query.
async function Deliveries({ searchParams }: { searchParams: SearchParams }) {
  const filters = toFilters(await searchParams);
  await prefetchList(deliveriesQuery(filters));
  return (
    <Hydrate>
      <div className="flex flex-wrap items-center gap-2">
        <StateFilter filters={filters} />
        <ActiveFilters filters={filters} />
        <div className="ml-auto">
          <ResponseFilter filters={filters} />
        </div>
      </div>
      <DeliveryList filters={filters} />
    </Hydrate>
  );
}

function LoadingDeliveries() {
  return (
    <Card aria-busy="true" aria-label="Loading deliveries" className="flex flex-col gap-3">
      {Array.from({ length: 8 }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows that never reorder
        <div key={row} className="flex items-center gap-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="hidden h-4 w-16 md:block" />
          <Skeleton className="hidden h-4 w-24 md:block" />
        </div>
      ))}
    </Card>
  );
}
