"use client";

import classNames from "classnames";
import { type ComponentProps, useEffect, useState } from "react";
import type { ThemedToken } from "shiki/core";
import type { Language } from "@/lib/highlight";
import { coloured } from "./CodeBlock";


const LAYER =
  "col-start-1 row-start-1 m-0 whitespace-pre-wrap wrap-break-word p-3.5 font-mono text-small leading-[1.65]";

export function CodeEditor({
  value,
  onChange,
  language,
  className,
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  language: Language;
} & Omit<ComponentProps<"textarea">, "value" | "onChange">) {
  // The tokens together with the text they were made from: tokens for older text would no longer
  // line up with what's in the textarea.
  const [result, setResult] = useState<{ code: string; lines: ThemedToken[][] } | null>(null);

  useEffect(() => {
    let current = true;
    import("@/lib/highlight")
      .then(({ tokenize }) => tokenize(value, language))
      .then((lines) => current && setResult({ code: value, lines }))
      // If Shiki fails to load, the plain text keeps showing.
      .catch(() => {});
    // The text changed again before this finished: drop this result.
    return () => {
      current = false;
    };
  }, [value, language]);

  return (
    <div
      className={classNames(
        "grid rounded-xl border border-line-2 bg-card-2 has-aria-invalid:border-dead",
        // Focus shows on this box, which has the border and corners, like Input's FIELD_FOCUS.
        "has-focus-visible:border-(--focus) has-focus-visible:ring-1 has-focus-visible:ring-(--focus)",
        className,
      )}
    >
      <pre aria-hidden className={classNames(LAYER, "pointer-events-none text-fg")}>
        {result?.code === value ? coloured(result.lines) : value}
        {/* A trailing newline has no height on its own: this keeps the last empty line. */}
        {"\n "}
      </pre>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        className={classNames(
          LAYER,
          "resize-none overflow-hidden bg-transparent text-transparent caret-fg outline-none",
        )}
        {...props}
      />
    </div>
  );
}
