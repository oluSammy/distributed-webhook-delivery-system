"use client";

import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/Menu";
import {
  type DeliveryFilters,
  deliveriesPage,
  type ResponseFilter as Filter,
  RESPONSE_FILTERS,
} from "@/lib/deliveries";

const LABELS: Record<Filter, string> = {
  all: "All",
  "2xx": "2xx",
  "3xx": "3xx",
  "4xx": "4xx",
  "5xx": "5xx",
  timeout: "Timeout",
  conn_refused: "Connection refused",
};

// The response filter: a menu of what the receiver answered on the last attempt that counted.
// Choosing one changes the address (?response=4xx), keeping the other filters; "All" takes it out.
export function ResponseFilter({ filters }: { filters: DeliveryFilters }) {
  const router = useRouter();
  return (
    <Menu>
      <MenuTrigger className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-line-2 bg-card pr-3 pl-4 text-small text-fg-2 hover:text-fg data-[state=open]:text-fg">
        Response: <span className="text-fg">{LABELS[filters.response]}</span>
        <ChevronDown aria-hidden className="size-4 text-fg-3" />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuRadioGroup
          value={filters.response}
          onValueChange={(response) =>
            router.push(deliveriesPage({ ...filters, response: response as Filter }))
          }
        >
          {RESPONSE_FILTERS.map((response) => (
            <MenuRadioItem key={response} value={response}>
              {LABELS[response]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
