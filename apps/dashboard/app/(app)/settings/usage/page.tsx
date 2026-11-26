import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { prefetch } from "@/lib/prefetch";
import { usageQuery } from "@/lib/queries";
import { SettingsHeader } from "../SettingsHeader";
import { SettingsLoading } from "../SettingsLoading";
import { UsageView } from "./UsageView";

export const metadata: Metadata = { title: "Usage & limits · Settings · Webhooks" };

export default function UsageSettingsPage() {
  return (
    <>
      <SettingsHeader section="usage" />
      <Suspense fallback={<SettingsLoading />}>
        <UsageAndLimits />
      </Suspense>
    </>
  );
}

// Prefetches this section's data on the server, then hands it to UsageView.
async function UsageAndLimits() {
  await prefetch(usageQuery());
  return (
    <Hydrate>
      <UsageView />
    </Hydrate>
  );
}
