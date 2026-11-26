import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { TopBar } from "@/components/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch } from "@/lib/prefetch";
import { endpointsQuery } from "@/lib/queries";
import { CreateEndpoint } from "./CreateEndpoint";
import { EndpointList } from "./EndpointList";

export const metadata: Metadata = { title: "Endpoints · Webhooks" };

export default function EndpointsPage() {
  return (
    <>
      <TopBar title="Endpoints" subtitle="URLs that receive your webhooks">
        <CreateEndpoint />
      </TopBar>
      <Suspense fallback={<LoadingEndpoints />}>
        <Endpoints />
      </Suspense>
    </>
  );
}

// Prefetches the endpoints (the sidebar's count uses the same query), then hands them to the list.
async function Endpoints() {
  await prefetch(endpointsQuery());
  return (
    <Hydrate>
      <EndpointList />
    </Hydrate>
  );
}

function LoadingEndpoints() {
  return (
    <section aria-busy="true" aria-label="Loading endpoints" className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Skeleton className="h-8.5 w-16 rounded-full" />
        <Skeleton className="h-8.5 w-20 rounded-full" />
        <Skeleton className="h-8.5 w-20 rounded-full" />
      </div>
      <Skeleton className="h-72 w-full rounded-inset" />
    </section>
  );
}
