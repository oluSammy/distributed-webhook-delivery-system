import type { Metadata } from "next";
import { Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { getMe, prefetch } from "@/lib/prefetch";
import { keysQuery } from "@/lib/queries";
import { SettingsHeader } from "../SettingsHeader";
import { SettingsLoading } from "../SettingsLoading";
import { KeysView } from "./KeysView";

export const metadata: Metadata = { title: "API keys · Settings · Webhooks" };

export default function ApiKeysSettingsPage() {
  return (
    <>
      <SettingsHeader section="api-keys" />
      <Suspense fallback={<SettingsLoading />}>
        <Keys />
      </Suspense>
    </>
  );
}

// Prefetches this section's data on the server, then hands it to KeysView.
async function Keys() {
  await Promise.all([getMe(), prefetch(keysQuery())]);
  return (
    <Hydrate>
      <KeysView />
    </Hydrate>
  );
}
