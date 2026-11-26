"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

export const LazyDeliveryChart = dynamic(
  () => import("./DeliveryChart").then((module) => module.DeliveryChart),
  {
    ssr: false,
    loading: () => <Skeleton className="h-87 w-full rounded-inset" />,
  },
);
