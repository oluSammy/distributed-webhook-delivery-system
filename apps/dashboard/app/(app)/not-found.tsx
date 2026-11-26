import { SearchX } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Problem } from "@/components/Problem";
import { Button } from "@/components/ui/Button";
import type { Me } from "@/lib/api";
import { getMe } from "@/lib/prefetch";
import { NotFoundDetails } from "./NotFoundDetails";

// When a page calls notFound(): apiGet does on a 404, which is also what the API answers for
// another workspace's endpoint, delivery or event. Shown inside the sidebar layout.
export default function NotFound() {
  return (
    <Problem icon={SearchX} title="Not found, or not in this workspace" actions={null}>
      <p className="mb-4">
        It may have been deleted, or the address is wrong. Or it belongs to another workspace.
      </p>
      {/* Who's signed in is only known per request; until then, just the way back. */}
      <Suspense
        fallback={
          <Button variant="primary" asChild>
            <Link href="/">Back to Overview</Link>
          </Button>
        }
      >
        <Details />
      </Suspense>
    </Problem>
  );
}

async function Details() {
  let me: Me | null = null;
  try {
    me = await getMe();
  } catch (error) {
    unstable_rethrow(error);
  }
  return <NotFoundDetails me={me} />;
}
