import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch } from "@/lib/prefetch";
import { endpointHealthQuery, endpointQuery, endpointRecentQuery } from "@/lib/queries";
import { EndpointView } from "./EndpointView";

export const metadata: Metadata = { title: "Endpoint · Webhooks" };

type Params = Promise<{ id: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EndpointPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LoadingEndpoint />}>
      <Endpoint params={params} />
    </Suspense>
  );
}

// Fetches the endpoint, its newest deliveries and its live health (for the banners) at the same
// time, then hands them to EndpointView. The health is nice to have: if it can't be read, the
// banners say less and the page still shows; the browser tries again.
async function Endpoint({ params }: { params: Params }) {
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  await Promise.all([
    prefetch(endpointQuery(id)),
    prefetch(endpointRecentQuery(id)),
    prefetch(endpointHealthQuery(id)).catch((error) => unstable_rethrow(error)),
  ]);
  return (
    <Hydrate>
      <EndpointView id={id} />
    </Hydrate>
  );
}

function LoadingEndpoint() {
  return (
    <section aria-busy="true" aria-label="Loading endpoint" className="flex flex-col gap-5">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-7 w-72" />
      <Skeleton className="h-4 w-96" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
      <Skeleton className="h-72 w-full rounded-card" />
    </section>
  );
}
