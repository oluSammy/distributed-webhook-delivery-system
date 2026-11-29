"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button } from "./Button";
import { CopyButton } from "./CopyButton";

const KNOWN_START = /^(whsec_|whk_[a-z]+_)/;

const VISIBLE_AFTER_START = 4;

export function SecretValue({ value, label }: { value: string; label: string }) {
  const [shown, setShown] = useState(false);
  const start = value.slice(0, (value.match(KNOWN_START)?.[0].length ?? 0) + VISIBLE_AFTER_START);

  return (
    <div className="flex items-center gap-1 rounded-inset border border-line bg-card-2 py-1.5 pr-1.5 pl-4">
      <code className="min-w-0 flex-1 break-all font-mono text-caption leading-[1.65]">
        {shown ? (
          value
        ) : (
          <>
            {start}
            <span aria-hidden>••••••••••••••••</span>
            <span className="sr-only">, the rest hidden</span>
          </>
        )}
      </code>
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label={`Show ${label}`}
        aria-pressed={shown}
        title={shown ? "Hide" : "Show"}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </Button>
      <CopyButton value={value} label={`Copy ${label}`} />
    </div>
  );
}
