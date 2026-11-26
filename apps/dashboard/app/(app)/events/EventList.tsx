"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Zap } from "lucide-react";
import Link from "next/link";
import { EventDeliveries } from "@/components/EventDeliveries";
import { LocalTime } from "@/components/LocalTime";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ShortId } from "@/components/ui/ShortId";
import { Table, Td, Th } from "@/components/ui/Table";
import { Tag } from "@/components/ui/Tag";
import { eventsQuery } from "@/lib/queries";

// The events, of one type or all: the first page came from the server; "Load more" fetches the
// next in the browser. Each type is its own cached list.
export function EventList({ type }: { type: string | null }) {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } =
    useInfiniteQuery(eventsQuery(type));
  const rows = data?.pages.flatMap((page) => page.events) ?? [];

  if (rows.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-2 py-12 text-center">
        <Zap aria-hidden className="size-6 text-fg-3" />
        <h2 className="text-heading font-semibold">
          {type ? `No ${type} events` : "No events yet"}
        </h2>
        <p className="max-w-md text-fg-2">
          {type
            ? "Check the type's spelling, or show every type."
            : "Events arrive when your code sends them with POST /api/events and one of your API keys."}
        </p>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Table label="Events">
        <thead>
          <tr>
            <Th>Received</Th>
            <Th>Type</Th>
            <Th>Event</Th>
            <Th>Deliveries</Th>
            <Th align="right">
              <span className="sr-only">Open</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((event) => (
            <tr key={event.id}>
              <Td>
                <LocalTime iso={event.created_at} />
              </Td>
              <Td>
                <Tag>{event.type}</Tag>
              </Td>
              <Td>
                <ShortId id={event.id} label="event id" />
              </Td>
              <Td>
                <EventDeliveries event={event} />
              </Td>
              <Td align="right">
                <Button size="sm" asChild>
                  <Link href={`/events/${event.id}`}>Open</Link>
                </Button>
              </Td>
            </tr>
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
