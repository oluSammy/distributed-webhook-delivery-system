import type { Metadata } from "next";
import { Suspense } from "react";
// import { FindById } from "@/components/FindById";
import { Hydrate } from "@/components/Hydrate";
import { TopBar } from "@/components/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch, prefetchList } from "@/lib/prefetch";
import { eventsQuery, eventTypesQuery } from "@/lib/queries";
import { EventList } from "./EventList";
import { TypeFilter } from "./TypeFilter";

export const metadata: Metadata = { title: "Events · Webhooks" };

type SearchParams = Promise<{ type?: string }>;

export default function EventsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <TopBar
        title="Events"
        subtitle="What your code reported · newest first"
        // search={<FindById placeholder="Search by event id" />}
      />
      <Suspense fallback={<LoadingEvents />}>
        <Events searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Prefetches the first page for the type in the address, and the registered types for the
// filter, then hands them on.
async function Events({ searchParams }: { searchParams: SearchParams }) {
  const { type = null } = await searchParams;
  await Promise.all([prefetchList(eventsQuery(type)), prefetch(eventTypesQuery())]);
  return (
    <Hydrate>
      <TypeFilter value={type} />
      <EventList type={type} />
    </Hydrate>
  );
}

function LoadingEvents() {
  return (
    <section aria-busy="true" aria-label="Loading events" className="flex flex-col gap-3">
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-96 w-full rounded-inset" />
    </section>
  );
}
