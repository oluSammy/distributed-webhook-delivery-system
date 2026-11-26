import { unstable_rethrow } from "next/navigation";
import { Hydrate } from "@/components/Hydrate";
import { getMe } from "@/lib/prefetch";
import { PauseBannerView } from "./PauseBannerView";

// Shown above every page while an operator has paused sending, for this workspace or for everyone.
// The pause state comes with /api/me, which the request has already asked for (the sidebar), so
// this costs no request. If it can't be read, nothing: the page shows its own error.
export async function PauseBanner() {
  try {
    await getMe();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
  return (
    <Hydrate>
      <PauseBannerView />
    </Hydrate>
  );
}
