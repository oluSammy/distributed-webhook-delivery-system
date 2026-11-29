"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DeliveriesOfEvent } from "@/components/DeliveriesOfEvent";
// import { FindById } from "@/components/FindById";
import { LocalTime } from "@/components/LocalTime";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { Card } from "@/components/ui/Card";
import { CodeBlock } from "@/components/ui/CodeBlock";
import { ShortId } from "@/components/ui/ShortId";
import { eventDeliveriesQuery, eventQuery } from "@/lib/queries";

// One event: when it arrived, its payload, and its deliveries. The page prefetched both queries.
export function EventView({ id }: { id: string }) {
  const { data: event } = useQuery(eventQuery(id));
  const deliveries = useQuery(eventDeliveriesQuery(id)).data?.deliveries;
  if (!event || !deliveries) {
    return null; // only if the prefetch was dropped; the page's own skeleton covered loading
  }
  const payload = JSON.stringify(event.payload, null, 2);

  return (
    <>
      <header className="flex flex-wrap items-start gap-3 border-b border-line pt-1 pb-4">
        <div className="mr-auto flex min-w-0 flex-col gap-2">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-small text-fg-3">
            <Link href="/events" className="text-fg-2 hover:underline">
              Events
            </Link>
            <ChevronRight aria-hidden className="size-3.5" />
            <span aria-current="page">
              <ShortId id={event.id} label="event id" />
            </span>
          </nav>
          <h1 className="font-mono text-xl font-semibold">{event.type}</h1>
        </div>
        <ThemeSwitch />
        {/* <FindById /> */}
      </header>

      <section
        aria-label="Event facts"
        className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]"
      >
        <Fact label="Received">
          <LocalTime iso={event.created_at} />
        </Fact>
        <Fact label="Deliveries made">
          {event.deliveries_created_at ? (
            <LocalTime iso={event.deliveries_created_at} />
          ) : (
            "Not yet: being made now"
          )}
        </Fact>
        <Fact label="Event">
          <ShortId id={event.id} label="event id" />
        </Fact>
      </section>

      <div className="flex flex-wrap items-start gap-5">
        <Card aria-labelledby="payload-h" className="min-w-0 flex-[2_1_380px]">
          <h2 id="payload-h" className="mb-3 text-heading font-semibold">
            Payload
          </h2>
          <CodeBlock code={payload} language="json" copyLabel="Copy payload" />
        </Card>
        <Card aria-labelledby="deliveries-h" className="min-w-0 flex-[3_1_480px]">
          <h2 id="deliveries-h" className="mb-1 text-heading font-semibold">
            Deliveries
          </h2>
          <p className="mb-4 text-fg-3">One for each endpoint whose subscriptions matched.</p>
          {deliveries.length === 0 ? (
            <p className="text-fg-2">
              {event.deliveries_created_at
                ? "No endpoint was subscribed to this type when it arrived."
                : "Its deliveries are being made. Reload in a moment."}
            </p>
          ) : (
            <DeliveriesOfEvent label="Deliveries of this event" deliveries={deliveries} />
          )}
        </Card>
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card className="px-4 py-3.5">
      <p className="text-small text-fg-2">{label}</p>
      <p className="mt-1 font-medium">{children}</p>
    </Card>
  );
}
