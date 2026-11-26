import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { TopBar } from "@/components/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch, prefetchList } from "@/lib/prefetch";
import { dlqCountsQuery, dlqQuery } from "@/lib/queries";
import { DeadLetterQueue } from "./DeadLetterQueue";

export const metadata: Metadata = { title: "Dead-letter queue · Webhooks" };

type SearchParams = Promise<{ reason?: string }>;

export default function DeadLetterPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <TopBar
        title="Dead-letter queue"
        subtitle="Deliveries we gave up on · redeliver or discard them"
      />
      <Suspense fallback={<LoadingQueue />}>
        <Queue searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Prefetches the first page for the reason in the address, and the counts (also the sidebar's),
// then hands them to the queue.
async function Queue({ searchParams }: { searchParams: SearchParams }) {
  const { reason = null } = await searchParams;
  await Promise.all([prefetchList(dlqQuery(reason)), prefetch(dlqCountsQuery())]);
  return (
    <Hydrate>
      <DeadLetterQueue reason={reason} />
    </Hydrate>
  );
}

function LoadingQueue() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading the dead-letter queue"
      className="flex flex-col gap-4"
    >
      <div className="flex gap-2">
        <Skeleton className="h-8.5 w-20 rounded-full" />
        <Skeleton className="h-8.5 w-36 rounded-full" />
        <Skeleton className="h-8.5 w-28 rounded-full" />
      </div>
      <Skeleton className="h-96 w-full rounded-inset" />
    </section>
  );
}
