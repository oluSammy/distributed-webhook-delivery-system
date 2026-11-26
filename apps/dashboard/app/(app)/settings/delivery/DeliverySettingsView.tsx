"use client";

import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { meQuery, retryPolicyQuery } from "@/lib/queries";
import { OwnersOnly } from "../OwnersOnly";
import { RetryPolicyForm } from "../RetryPolicyForm";

// The retry policy: owners change it; members see what it means.
export function DeliverySettingsView() {
  const me = useQuery(meQuery()).data;
  const policy = useQuery(retryPolicyQuery()).data;
  if (!me || !policy) {
    return null;
  }
  const tenant = me.tenants.find((t) => t.id === me.tenant_id);
  const isOwner = tenant?.role === "owner";
  return (
    <>
      {!isOwner && <OwnersOnly tenant={tenant?.name ?? "this workspace"} />}
      <Card aria-labelledby="retries-h">
        <h2 id="retries-h" className="text-heading font-semibold">
          Retry policy
        </h2>
        <p className="mb-4 max-w-xl text-fg-3">
          When an endpoint fails, how often to try again, and when to give up and move the delivery
          to the dead-letter queue.
        </p>
        <RetryPolicyForm policy={policy} canEdit={isOwner} />
      </Card>
    </>
  );
}
