import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch } from "@/lib/prefetch";
import { eventDeliveriesQuery, eventQuery } from "@/lib/queries";
import { EventView } from "./EventView";

export const metadata: Metadata = { title: "Event · Webhooks" };

type Params = Promise<{ id: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EventPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LoadingEvent />}>
      <Event params={params} />
    </Suspense>
  );
}

// The event and its deliveries, fetched at the same time, then handed to EventView. An unknown id
// is not found, as before.
async function Event({ params }: { params: Params }) {
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  await Promise.all([prefetch(eventQuery(id)), prefetch(eventDeliveriesQuery(id))]);
  return (
    <Hydrate>
      <EventView id={id} />
    </Hydrate>
  );
}

function LoadingEvent() {
  return (
    <section aria-busy="true" aria-label="Loading event" className="flex flex-col gap-5">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-7 w-64" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      <Skeleton className="h-80 w-full rounded-card" />
    </section>
  );
}
