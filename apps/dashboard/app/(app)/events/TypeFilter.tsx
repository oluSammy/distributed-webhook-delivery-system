"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Chip } from "@/components/ui/Chip";
import { Select } from "@/components/ui/Select";
import { eventTypesQuery } from "@/lib/queries";

// Up to this many types show as chips; more would be a wall of them, so a dropdown instead.
const MAX_CHIPS = 8;

// Show only one type of event, chosen from the registered ones. The address keeps it (?type=), so
// it can be bookmarked or shared. A type that's since been removed stays in the list while chosen,
// since its past events are still there.
export function TypeFilter({ value }: { value: string | null }) {
  const router = useRouter();
  // The registered types; shared with the subscription picker, so fetched once for both.
  const types = (useQuery(eventTypesQuery()).data?.event_types ?? []).map((type) => type.name);
  const options = value && !types.includes(value) ? [value, ...types] : types;
  const choose = (type: string | null) =>
    router.push(type ? `/events?type=${encodeURIComponent(type)}` : "/events");

  if (options.length <= MAX_CHIPS) {
    return (
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Event type</legend>
        <Chip pressed={value === null} onClick={() => choose(null)}>
          All types
        </Chip>
        {options.map((type) => (
          <Chip
            key={type}
            pressed={value === type}
            onClick={() => choose(type)}
            className="font-mono text-caption"
          >
            {type}
          </Chip>
        ))}
      </fieldset>
    );
  }
  return (
    <Select
      aria-label="Event type"
      value={value ?? ""}
      onChange={(event) => choose(event.target.value || null)}
      className="max-w-xs font-mono"
    >
      <option value="">Every type</option>
      {options.map((type) => (
        <option key={type} value={type}>
          {type}
        </option>
      ))}
    </Select>
  );
}
