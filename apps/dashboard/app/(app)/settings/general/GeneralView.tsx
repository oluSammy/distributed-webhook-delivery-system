"use client";

import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { meQuery } from "@/lib/queries";
import { OwnersOnly } from "../OwnersOnly";
import { TenantName } from "../TenantName";

// The workspace's name (owners change it) and its id, for support or the API.
export function GeneralView() {
  const me = useQuery(meQuery()).data;
  if (!me) {
    return null;
  }
  const tenant = me.tenants.find((t) => t.id === me.tenant_id);
  const isOwner = tenant?.role === "owner";
  return (
    <>
      {!isOwner && <OwnersOnly tenant={tenant?.name ?? "this workspace"} />}
      <Card aria-labelledby="workspace-h" className="flex flex-col gap-5">
        <h2 id="workspace-h" className="text-heading font-semibold">
          Workspace
        </h2>
        <TenantName name={tenant?.name ?? ""} canEdit={isOwner} />
        <div>
          <p className="text-small font-medium">Workspace id</p>
          <p className="mt-1 flex items-center gap-1.5">
            <code className="font-mono text-caption break-all text-fg-2">{me.tenant_id}</code>
            <CopyButton value={me.tenant_id} label="Copy workspace id" />
          </p>
        </div>
      </Card>
    </>
  );
}
