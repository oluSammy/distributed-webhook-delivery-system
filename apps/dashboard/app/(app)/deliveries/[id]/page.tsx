import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { Skeleton } from "@/components/ui/Skeleton";
import { prefetch } from "@/lib/prefetch";
import { deliveryQuery, retryPolicyQuery } from "@/lib/queries";
import { DeliveryView } from "./DeliveryView";

export const metadata: Metadata = { title: "Delivery · Webhooks" };

type Params = Promise<{ id: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function DeliveryPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<LoadingDelivery />}>
      <Delivery params={params} />
    </Suspense>
  );
}

// Fetches the delivery and the retry policy (for "1 of 10 failures used" and how long a wait can
// be) on the server, then hands them to DeliveryView. An unknown id is not found, as before.
async function Delivery({ params }: { params: Params }) {
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  await Promise.all([prefetch(deliveryQuery(id)), prefetch(retryPolicyQuery())]);
  return (
    <Hydrate>
      <DeliveryView id={id} />
    </Hydrate>
  );
}

function LoadingDelivery() {
  return (
    <section aria-busy="true" aria-label="Loading delivery" className="flex flex-col gap-5">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-7 w-80" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      <Skeleton className="h-96 w-full rounded-card" />
    </section>
  );
}
