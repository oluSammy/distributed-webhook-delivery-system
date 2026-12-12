import classNames from "classnames";
import type { ComponentProps } from "react";

export const FIELD_FOCUS =
  "focus-visible:border-(--focus) focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--focus)";

// A text box. It turns red when aria-invalid is set
export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={classNames(
        "h-10 w-full rounded-xl border border-line-2 bg-card-2 px-3.5 text-body text-fg",
        "placeholder:text-fg-3 aria-invalid:border-dead",
        FIELD_FOCUS,
        className,
      )}
      {...props}
    />
  );
}
