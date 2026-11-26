"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import type { Me } from "@/lib/api";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// The list page for each kind of address, to go back to.
const SECTIONS: Record<string, string> = {
  endpoints: "Endpoints",
  deliveries: "Deliveries",
  events: "Events",
};

// The details of "Not found": the id that was looked for (from the address), which workspace is
// being shown, and, for someone in more than one, a menu to switch and look again at the same
// address, since the API answers 404 for another workspace's ids too.
export function NotFoundDetails({ me }: { me: Me | null }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = pathname.match(UUID)?.[0];
  const section = pathname.split("/")[1] ?? "";
  const current = me?.tenants.find((tenant) => tenant.id === me.tenant_id);
  const others = me?.tenants.filter((tenant) => tenant.id !== me.tenant_id) ?? [];

  async function switchTo(tenantId: string) {
    const response = await fetch("/api/me/tenant", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tenant_id: tenantId }),
    });
    if (!response.ok) {
      toast("Couldn't switch workspace. Try again.");
      return;
    }
    // The same address again, now as the other workspace.
    // Nothing cached from the old workspace may show in the new one.
    queryClient.clear();
    router.refresh();
  }

  return (
    <div className="flex flex-col items-center gap-4">
      {id && (
        <div className="w-full rounded-inset border border-line bg-card-2 px-4 py-3 text-small">
          <p className="text-fg-3">You looked for</p>
          <p className="mt-0.5 font-mono break-all text-fg">{id}</p>
          {current && (
            <p className="mt-1.5 text-fg-3">
              It may belong to another workspace. You're in{" "}
              <strong className="font-medium text-fg-2">{current.name}</strong>.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {others.length > 0 && (
          <Menu>
            <MenuTrigger asChild>
              <Button>
                Switch workspace
                <ChevronDown aria-hidden />
              </Button>
            </MenuTrigger>
            <MenuContent align="center">
              <MenuLabel>Look in</MenuLabel>
              {others.map((tenant) => (
                <MenuItem key={tenant.id} onSelect={() => switchTo(tenant.id)}>
                  {tenant.name}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
        {SECTIONS[section] && (
          <Button asChild>
            <Link href={`/${section}`}>Go to {SECTIONS[section]}</Link>
          </Button>
        )}
        <Button variant="primary" asChild>
          <Link href="/">Back to Overview</Link>
        </Button>
      </div>
    </div>
  );
}
