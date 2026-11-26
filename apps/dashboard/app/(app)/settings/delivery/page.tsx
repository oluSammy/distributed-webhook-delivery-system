import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { getMe, prefetch } from "@/lib/prefetch";
import { retryPolicyQuery } from "@/lib/queries";
import { SettingsHeader } from "../SettingsHeader";
import { SettingsLoading } from "../SettingsLoading";
import { DeliverySettingsView } from "./DeliverySettingsView";

export const metadata: Metadata = { title: "Delivery settings · Settings · Webhooks" };

export default function DeliverySettingsPage() {
  return (
    <>
      <SettingsHeader section="delivery" />
      <Suspense fallback={<SettingsLoading />}>
        <Delivery />
      </Suspense>
    </>
  );
}

// Prefetches this section's data on the server, then hands it to DeliverySettingsView.
async function Delivery() {
  await Promise.all([getMe(), prefetch(retryPolicyQuery())]);
  return (
    <Hydrate>
      <DeliverySettingsView />
    </Hydrate>
  );
}
