import classNames from "classnames";
import { Tabs as RadixTabs } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

export const Tabs = RadixTabs.Root;

export function TabList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <RadixTabs.List
      aria-label={label}
      className="flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)]"
    >
      {children}
    </RadixTabs.List>
  );
}

export function Tab(props: ComponentProps<typeof RadixTabs.Trigger>) {
  return (
    <RadixTabs.Trigger
      className={
        "h-10.5 cursor-pointer whitespace-nowrap border-b-2 border-transparent px-3.5 " +
        "text-body text-fg-2 hover:text-fg data-[state=active]:border-accent data-[state=active]:text-fg"
      }
      {...props}
    />
  );
}

export function TabPanel({ className, ...props }: ComponentProps<typeof RadixTabs.Content>) {
  return <RadixTabs.Content className={classNames("pt-4", className)} {...props} />;
}
