"use client";

import { useQuery } from "@tanstack/react-query";
import { Ban, Gauge } from "lucide-react";
import Link from "next/link";
import { Banner } from "@/components/ui/Banner";
import { usageQuery } from "@/lib/queries";
import { usageLevel, usagePercent } from "@/lib/usage";

// Nothing below 80% of today's limit; a warning from 80%; at the limit, that new events are refused.
export function UsageBannerView() {
  const usage = useQuery(usageQuery()).data;
  if (!usage) {
    return null;
  }
  const level = usageLevel(usage);
  if (level === "ok") {
    return null;
  }
  const limit = usage.daily_limit.toLocaleString("en");
  const details = (
    <Link href="/settings/usage" className="font-medium underline">
      Usage
    </Link>
  );
  if (level === "full") {
    return (
      <Banner tone="dead" icon={Ban} action={details}>
        <strong>Today's limit of {limit} events is reached.</strong> New events are refused (429)
        until 00:00 UTC. Events already received are still delivered.
      </Banner>
    );
  }
  return (
    <Banner tone="fail" icon={Gauge} action={details}>
      <strong>
        {usagePercent(usage)}% of today's {limit} events used.
      </strong>{" "}
      At the limit, new events are refused until 00:00 UTC.
    </Banner>
  );
}
