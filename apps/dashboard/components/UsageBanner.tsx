import { unstable_rethrow } from "next/navigation";
import { Hydrate } from "@/components/Hydrate";
import { prefetch } from "@/lib/prefetch";
import { usageQuery } from "@/lib/queries";
import { UsageBannerView } from "./UsageBannerView";

// Shown above every page from 80% of today's event limit, and at the limit. If the usage can't be
// read, nothing: a missing warning shouldn't stop the page from showing.
export async function UsageBanner() {
  try {
    await prefetch(usageQuery());
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
  return (
    <Hydrate>
      <UsageBannerView />
    </Hydrate>
  );
}
