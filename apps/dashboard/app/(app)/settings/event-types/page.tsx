import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { prefetch } from "@/lib/prefetch";
import { eventTypesQuery } from "@/lib/queries";
import { SettingsHeader } from "../SettingsHeader";
import { SettingsLoading } from "../SettingsLoading";
import { EventTypesView } from "./EventTypesView";

export const metadata: Metadata = { title: "Event types · Settings · Webhooks" };

export default function EventTypesSettingsPage() {
  return (
    <>
      <SettingsHeader section="event-types" />
      <Suspense fallback={<SettingsLoading />}>
        <Types />
      </Suspense>
    </>
  );
}

// Prefetches this section's data on the server, then hands it to EventTypesView.
async function Types() {
  await prefetch(eventTypesQuery());
  return (
    <Hydrate>
      <EventTypesView />
    </Hydrate>
  );
}
