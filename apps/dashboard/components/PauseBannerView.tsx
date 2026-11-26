"use client";

import { useQuery } from "@tanstack/react-query";
import { CirclePause } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { meQuery } from "@/lib/queries";

// Nothing is lost while paused: events are accepted, and their deliveries wait to be sent.
export function PauseBannerView() {
  const paused = useQuery(meQuery()).data?.paused;
  if (!paused || (!paused.everyone && !paused.workspace)) {
    return null;
  }
  return (
    <Banner tone="pause" icon={CirclePause}>
      <strong>
        {paused.everyone
          ? "Sending is paused for everyone, for maintenance."
          : "Sending is paused for this workspace."}
      </strong>{" "}
      Events are still accepted, and their deliveries wait: nothing is sent until it's resumed.
    </Banner>
  );
}
