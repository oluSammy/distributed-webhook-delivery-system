"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CodeEditor } from "@/components/ui/CodeEditor";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/Dialog";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";
import { apiRequest, RequestError } from "@/lib/browser-api";
import type { EventType } from "@/lib/event-types";

// Shown when the type has no schema yet, so there's something to start from.
const EXAMPLE = `{
  "type": "object",
  "required": ["order_id"],
  "properties": {
    "order_id": { "type": "string" }
  }
}`;

export function EventSchema({ type }: { type: EventType }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const saved = Boolean(type.schema);
  // Switch off with nothing saved: there's nothing to change.
  const unchanged = !enabled && !saved;

  // Each time it opens: start from what's saved (or the example), with no old errors.
  function onOpenChange(next: boolean) {
    if (next) {
      setEnabled(saved);
      setText(type.schema ? JSON.stringify(type.schema, null, 2) : EXAMPLE);
      setErrors([]);
    }
    setOpen(next);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unchanged) {
      return;
    }
    let schema: unknown;
    if (enabled) {
      try {
        schema = JSON.parse(text);
      } catch {
        setErrors(["That isn't valid JSON."]);
        return;
      }
    }
    setBusy(true);
    setErrors([]);
    try {
      if (enabled) {
        await apiRequest("PUT", `/api/event-types/${type.name}/schema`, schema);
        toast(`Schema saved for ${type.name}`);
      } else {
        await apiRequest("DELETE", `/api/event-types/${type.name}/schema`);
        toast(`Schema removed from ${type.name}`);
      }
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ["event-types"] });
    } catch (err) {
      if (err instanceof RequestError) {
        // Every problem the API found, not just the first.
        setErrors(err.details.length ? err.details.map((d) => d.message) : [err.message]);
      } else {
        setErrors(["Couldn't save it. Try again."]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Schema for ${type.name}`}>
          Schema
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Schema for ${type.name}`}
        description="With strict schema on, events whose payload doesn't match the schema are refused (422)."
      >
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <Switch
            label="Check payloads against a schema"
            checked={enabled}
            onCheckedChange={(checked) => {
              setEnabled(checked);
              setErrors([]);
            }}
          />
          {enabled ? (
            <>
              {!saved && (
                <p className="text-small text-fg-3">
                  Here's an example to start from: nothing is saved until you click Save schema.
                </p>
              )}
              <CodeEditor
                value={text}
                onChange={setText}
                language="json"
                aria-label="JSON Schema"
                aria-invalid={errors.length ? true : undefined}
                rows={12}
              />
            </>
          ) : (
            <p className="text-small text-fg-3">
              {saved
                ? "Saving removes the schema: payloads of this type won't be checked."
                : "No schema: payloads of this type aren't checked."}
            </p>
          )}
          {errors.length > 0 && (
            <ul className="flex flex-col gap-1 text-caption text-dead">
              {errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button
              type="submit"
              variant={enabled ? "primary" : "danger"}
              disabled={busy || unchanged}
            >
              {busy ? "Saving…" : enabled ? "Save schema" : "Remove schema"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
