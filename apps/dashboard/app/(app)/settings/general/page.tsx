import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { getMe } from "@/lib/prefetch";
import { SettingsHeader } from "../SettingsHeader";
import { SettingsLoading } from "../SettingsLoading";
import { GeneralView } from "./GeneralView";

export const metadata: Metadata = { title: "General · Settings · Webhooks" };

export default function GeneralSettingsPage() {
  return (
    <>
      <SettingsHeader section="general" />
      <Suspense fallback={<SettingsLoading />}>
        <General />
      </Suspense>
    </>
  );
}

// Prefetches this section's data on the server, then hands it to GeneralView.
async function General() {
  await getMe();
  return (
    <Hydrate>
      <GeneralView />
    </Hydrate>
  );
}
