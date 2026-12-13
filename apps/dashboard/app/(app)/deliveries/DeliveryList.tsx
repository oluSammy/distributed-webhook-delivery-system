"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Send, X } from "lucide-react";
import Link from "next/link";
import { DeliveryState } from "@/components/DeliveryState";
import { LocalTime } from "@/components/LocalTime";
import { NextAttempt } from "@/components/NextAttempt";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ShortId } from "@/components/ui/ShortId";
import { Table, Td, Th } from "@/components/ui/Table";
import { Tag } from "@/components/ui/Tag";
import { type Delivery, type DeliveryFilters, deliveriesPage } from "@/lib/deliveries";
import { deliveriesQuery } from "@/lib/queries";

// The deliveries for these filters: the first page came from the server; "Load more" fetches the
// next in the browser. Each set of filters is its own cached list, so going back to a filter shows
// it at once.
export function DeliveryList({ filters }: { filters: DeliveryFilters }) {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } =
    useInfiniteQuery(deliveriesQuery(filters));
  const rows = data?.pages.flatMap((page) => page.deliveries) ?? [];

  if (rows.length === 0) {
    return <NoDeliveries filters={filters} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <Table label="Deliveries">
        <thead>
          <tr>
            <Th>Created</Th>
            <Th>Event</Th>
            <Th>Endpoint</Th>
            <Th>State</Th>
            <Th align="right">Attempts</Th>
            <Th>Last status or error</Th>
            <Th>Next attempt</Th>
            <Th align="right">
              <span className="sr-only">Open</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((delivery) => (
            <Row key={delivery.id} delivery={delivery} />
          ))}
        </tbody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-3 text-fg-3">
        <span className="tabular-nums">
          Showing {rows.length.toLocaleString("en")} · newest first
          {isFetchNextPageError && (
            <span role="alert" className="ml-2 text-dead">
              Couldn't load more. Try again.
            </span>
          )}
        </span>
        {hasNextPage && (
          <Button onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        )}
      </div>
    </div>
  );
}

// A chip for each endpoint or event filter, with an × that removes it. The endpoint's name comes
// from the first row, so it costs no request; with no rows, its short id stands in.
export function ActiveFilters({ filters }: { filters: DeliveryFilters }) {
  const { data } = useInfiniteQuery(deliveriesQuery(filters));
  const row = data?.pages[0]?.deliveries[0];
  const endpointName = row
    ? row.endpoint_description || row.endpoint_url || "Deleted endpoint"
    : `${filters.endpointId?.slice(0, 8)}…`;
  return (
    <>
      {filters.endpointId && (
        <FilterChip
          label={`Endpoint: ${endpointName}`}
          removeHref={deliveriesPage({ ...filters, endpointId: null })}
        />
      )}
      {filters.eventId && (
        <FilterChip
          label={`Event: ${filters.eventId.slice(0, 8)}…`}
          removeHref={deliveriesPage({ ...filters, eventId: null })}
        />
      )}
    </>
  );
}

function FilterChip({ label, removeHref }: { label: string; removeHref: string }) {
  return (
    <span className="inline-flex h-8.5 items-center gap-1 rounded-full border border-accent-line bg-accent-soft pr-1 pl-3.5 text-small">
      <span className="max-w-60 truncate">{label}</span>
      <Link
        href={removeHref}
        aria-label={`Remove filter ${label}`}
        className="inline-flex size-6.5 items-center justify-center rounded-full text-fg-2 hover:bg-hover hover:text-fg"
      >
        <X aria-hidden className="size-3.5" />
      </Link>
    </span>
  );
}

function NoDeliveries({ filters }: { filters: DeliveryFilters }) {
  const filtered =
    filters.state !== "all" || filters.response !== "all" || filters.endpointId || filters.eventId;
  // A test goes to one endpoint: straight to it when the list is filtered to one.
  const testHref = filters.endpointId ? `/endpoints/${filters.endpointId}` : "/endpoints";
  return (
    <Card className="flex flex-col items-center gap-2 py-12 text-center">
      <Send aria-hidden className="size-6 text-fg-3" />
      <h2 className="text-heading font-semibold">
        {filtered ? "No deliveries match these filters" : "No deliveries yet"}
      </h2>
      <p className="max-w-md text-fg-2">
        {filtered
          ? "Try another state or response, or clear the filters. Deliveries are made when an event matches an endpoint's subscriptions."
          : "A delivery is made when an event matches an endpoint's subscriptions. Send an event to see one here."}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {filtered && (
          <Button asChild>
            <Link href="/deliveries">Clear filters</Link>
          </Button>
        )}
        <Button variant="primary" asChild>
          <Link href={testHref}>Send a test event</Link>
        </Button>
      </div>
    </Card>
  );
}

function Row({ delivery }: { delivery: Delivery }) {
  return (
    <tr>
      <Td>
        <LocalTime iso={delivery.created_at} />
      </Td>
      <Td>
        <span className="flex items-center gap-2">
          <Tag>{delivery.event_type ?? "unknown"}</Tag>
          <ShortId id={delivery.event_id} label="event id" />
        </span>
      </Td>
      <Td>
        <Link
          href={`/endpoints/${delivery.endpoint_id}`}
          title={delivery.endpoint_url ?? undefined}
          className="font-medium hover:underline"
        >
          {delivery.endpoint_description || delivery.endpoint_url || "Deleted endpoint"}
        </Link>
      </Td>
      <Td>
        <DeliveryState delivery={delivery} />
      </Td>
      <Td align="right" className="tabular-nums">
        {delivery.attempt_count}
        {delivery.throttled_count > 0 && (
          <span className="text-fg-3"> · {delivery.throttled_count} throttled</span>
        )}
      </Td>
      <Td>
        <LastResult delivery={delivery} />
      </Td>
      <Td>
        <NextAttempt delivery={delivery} />
      </Td>
      <Td align="right">
        <Button size="sm" asChild>
          <Link href={`/deliveries/${delivery.id}`}>Open</Link>
        </Button>
      </Td>
    </tr>
  );
}

// The last attempt's HTTP status, or why there was none ("timeout"), or a dash before any attempt.
function LastResult({ delivery }: { delivery: Delivery }) {
  const result = delivery.last_status ?? delivery.last_error_kind;
  return result === null ? (
    <span className="text-fg-3">—</span>
  ) : (
    <span className="font-mono text-caption">{result}</span>
  );
}
