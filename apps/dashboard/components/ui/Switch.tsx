"use client";

import { Switch as RadixSwitch } from "radix-ui";
import { type ComponentProps, useId } from "react";

// An on/off switch with its label. Radix gives it the switch role and Space to toggle it.
export function Switch({
  label,
  ...props
}: { label: string } & Omit<ComponentProps<typeof RadixSwitch.Root>, "children">) {
  const id = useId();
  return (
    <div className="inline-flex items-center gap-2.5">
      <RadixSwitch.Root
        id={id}
        className="relative h-5.5 w-9.5 shrink-0 rounded-full border border-line-2 bg-card-3 transition-colors data-[state=checked]:border-transparent data-[state=checked]:bg-accent"
        {...props}
      >
        <RadixSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-fg-3 transition-transform data-[state=checked]:translate-x-4.5 data-[state=checked]:bg-accent-ink" />
      </RadixSwitch.Root>
      <label htmlFor={id} className="cursor-pointer text-small font-medium">
        {label}
      </label>
    </div>
  );
}
