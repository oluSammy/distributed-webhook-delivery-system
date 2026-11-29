import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { Hydrate } from "@/components/Hydrate";
import { OnboardingGuide } from "@/components/OnboardingGuide";
import { PauseBanner } from "@/components/PauseBanner";
import { LiveSidebar, Sidebar } from "@/components/Sidebar";
import { UsageBanner } from "@/components/UsageBanner";
import { getMe, prefetch } from "@/lib/prefetch";
import { dlqCountsQuery, endpointsQuery } from "@/lib/queries";
import { COLLAPSED_COOKIE } from "@/lib/sidebar";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-410 flex-col gap-3 p-3 md:flex-row md:items-start md:gap-5 md:p-5">
      <a
        href="#content"
        className="sr-only rounded-full bg-accent font-medium text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <Suspense fallback={<Sidebar me={null} />}>
        <SignedInSidebar />
      </Suspense>
      <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-5 outline-none">
        {/* Only from 80% of today's event limit. It never holds up the page: until the API
            answers, nothing is shown in its place. */}
        <Suspense fallback={null}>
          <PauseBanner />
        </Suspense>
        <Suspense fallback={null}>
          <UsageBanner />
        </Suspense>
        {/* Only on a page a getting-started step links to. It reads the address in the browser,
            so it needs its own Suspense boundary. */}
        <Suspense fallback={null}>
          <OnboardingGuide />
        </Suspense>
        {children}
      </main>
    </div>
  );
}

// The sidebar's data, fetched on the server and handed to it. If /api/me fails, the sidebar keeps
// its empty frame, so the page's own error shows inside the layout instead of the whole screen
// failing; a redirect to sign in (a 401) still goes through. The counts are nice to have: without
// them the sidebar shows none.
async function SignedInSidebar() {
  const collapsed = (await cookies()).get(COLLAPSED_COOKIE)?.value === "collapsed";
  try {
    await Promise.all([
      getMe(),
      quietly(prefetch(endpointsQuery())),
      quietly(prefetch(dlqCountsQuery())),
    ]);
  } catch (error) {
    unstable_rethrow(error);
    return <Sidebar me={null} collapsed={collapsed} />;
  }
  return (
    <Hydrate>
      <LiveSidebar collapsed={collapsed} />
    </Hydrate>
  );
}

// A fetch whose failure shouldn't stop the page; a redirect to sign in still goes through.
async function quietly<T>(fetching: Promise<T>): Promise<T | null> {
  try {
    return await fetching;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}
