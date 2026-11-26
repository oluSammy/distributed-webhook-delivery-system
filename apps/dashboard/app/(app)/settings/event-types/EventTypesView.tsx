"use client";

import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { eventTypesQuery } from "@/lib/queries";
import { EventTypes } from "../EventTypes";

// The types your code may send. Anyone in the workspace can add or remove them.
export function EventTypesView() {
  const event_types = useQuery(eventTypesQuery()).data?.event_types;
  if (!event_types) {
    return null;
  }
  return (
    <Card aria-labelledby="types-h">
      <h2 id="types-h" className="text-heading font-semibold">
        Event types
      </h2>
      <p className="mb-4 max-w-xl text-fg-3">
        The types your code may send. An endpoint receives the ones its subscriptions match.
      </p>
      <EventTypes types={event_types} />
    </Card>
  );
}
