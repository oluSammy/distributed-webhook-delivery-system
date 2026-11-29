"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, Play, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CodeBlock } from "@/components/ui/CodeBlock";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { apiPost, apiRequest, RequestError } from "@/lib/browser-api";
import type { DeliveryDetail } from "@/lib/deliveries";
import { type Endpoint, endpointName } from "@/lib/endpoints";
import { formatDuration } from "@/lib/format";
import { deliveryQuery } from "@/lib/queries";
import { EditEndpointDialog } from "./EditEndpoint";
import { ReplayDialog } from "./ReplayDialog";
import { RotateSecret } from "./RotateSecret";

// The buttons at the top of an endpoint's page, in the design's order.
export function EndpointActions({ endpoint }: { endpoint: Endpoint }) {
  return (
    <div className="flex flex-wrap gap-2">
      <EditEndpointDialog endpoint={endpoint} />
      <SendTest endpoint={endpoint} />
      <PauseOrResume endpoint={endpoint} />
      <ReplayDialog endpoint={endpoint} />
      <RotateSecret endpointId={endpoint.id} />
      <DeleteEndpoint endpoint={endpoint} />
    </div>
  );
}

// How long to watch a test delivery before pointing to its own page instead.
const WATCH_SECONDS = 30;

// Sends a test event, then watches its delivery until the first attempt is recorded, and shows
// what the endpoint answered.
function SendTest({ endpoint }: { endpoint: Endpoint }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [deliveryId, setDeliveryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { result, gaveUp } = useFirstAttempt(deliveryId);
  const resultId = result?.id;

  // Once the result is in, Recent deliveries shows the test as delivered (or failed), not pending,
  // and getting started sees step 3 done if it arrived.
  useEffect(() => {
    if (resultId) {
      queryClient.invalidateQueries({ queryKey: ["deliveries", "recent", endpoint.id] });
      queryClient.invalidateQueries({ queryKey: ["onboarding"] });
    }
  }, [resultId, queryClient, endpoint.id]);

  async function send() {
    setError(null);
    setDeliveryId(null);
    try {
      const sent = await apiPost<{ delivery_id: string }>(`/api/endpoints/${endpoint.id}/test`);
      setDeliveryId(sent.delivery_id);
      // The new test delivery belongs in this endpoint's Recent deliveries.
      queryClient.invalidateQueries({ queryKey: ["deliveries", "recent", endpoint.id] });
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Couldn't send the test. Try again.");
    }
  }

  function close(next: boolean) {
    setOpen(next);
    if (!next) {
      setDeliveryId(null);
      setError(null);
    }
  }

  const waiting = deliveryId !== null && !result && !gaveUp;
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button disabled={endpoint.state !== "active"} data-guide="delivered">
          <Send aria-hidden />
          Send test event
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Send a test event"
        description={`One signed webhook.test event goes to ${endpointName(endpoint)} only, like any other delivery. It doesn't count as one of your events.`}
      >
        <div aria-live="polite" className="flex flex-col gap-3">
          {waiting && <p className="text-fg-2">Sending to {new URL(endpoint.url).host}…</p>}
          {result?.attempts[0] && <TestResult attempt={result.attempts[0]} />}
          {gaveUp && <p className="text-fg-2">No answer yet. It keeps trying in the background.</p>}
          {error && (
            <p role="alert" className="text-small text-dead">
              {error}
            </p>
          )}
          {deliveryId && (result || gaveUp) && (
            <Link href={`/deliveries/${deliveryId}`} className="text-accent hover:underline">
              Open the delivery
            </Link>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
          <Button variant="primary" onClick={send} disabled={waiting}>
            {deliveryId ? "Send again" : "Send test event"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Watches a delivery once a second until its first attempt is recorded, for up to 30 seconds.
// result: the delivery with that attempt; gaveUp: 30 seconds passed without one. A new id (Send
// again) starts afresh; null stops watching. The checks are the delivery's own query, so its page,
// if opened, shows the same.
function useFirstAttempt(deliveryId: string | null) {
  const [gaveUp, setGaveUp] = useState(false);
  const { data } = useQuery({
    ...deliveryQuery(deliveryId ?? ""),
    enabled: deliveryId !== null,
    refetchInterval: (query) =>
      (query.state.data?.attempts.length ?? 0) > 0 || gaveUp ? false : 1000,
  });

  // The 30 seconds, as a timer of its own: the checks above stop with it.
  useEffect(() => {
    setGaveUp(false);
    if (!deliveryId) {
      return;
    }
    const timer = setTimeout(() => setGaveUp(true), WATCH_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [deliveryId]);

  const result = deliveryId && data && data.attempts.length > 0 ? data : null;
  return { result, gaveUp: gaveUp && !result };
}

// What the endpoint answered: delivered or failed, the status or error, the time taken and the
// body.
function TestResult({ attempt }: { attempt: DeliveryDetail["attempts"][number] }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={attempt.outcome === "success" ? "ok" : "fail"}>
          {attempt.outcome === "success" ? "Delivered" : "Failed"}
        </Badge>
        <span className="font-mono text-caption">
          {attempt.response_status ?? attempt.error_kind}
        </span>
        {attempt.latency_ms !== null && (
          <span className="text-fg-3">{formatDuration(attempt.latency_ms)}</span>
        )}
      </div>
      {attempt.response_body && (
        <CodeBlock code={attempt.response_body} copyLabel="Copy response body" />
      )}
    </>
  );
}

export function PauseOrResume({
  endpoint,
  size = "md",
  variant = "secondary",
}: {
  endpoint: Endpoint;
  size?: "sm" | "md";
  variant?: "secondary" | "primary";
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const paused = endpoint.state === "paused";

  async function run() {
    setBusy(true);
    try {
      await apiPost(`/api/endpoints/${endpoint.id}/${paused ? "resume" : "pause"}`);
      toast(paused ? "Endpoint resumed" : "Endpoint paused");
      // The endpoint (its state, health, the list) and its deliveries (parked or let go).
      queryClient.invalidateQueries({ queryKey: ["endpoints"] });
      queryClient.invalidateQueries({ queryKey: ["deliveries"] });
    } catch (err) {
      toast(err instanceof RequestError ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size={size} variant={variant}>
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? "Resume" : "Pause"}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={paused ? `Resume ${endpointName(endpoint)}?` : `Pause ${endpointName(endpoint)}?`}
        description={
          paused
            ? "Sending starts again straight away, with the deliveries that waited, oldest first."
            : "Nothing is sent to this endpoint until you resume it. New deliveries wait, and waiting uses up no attempts. One being sent right now finishes first."
        }
      >
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="primary" onClick={run} disabled={busy}>
              {paused ? "Resume endpoint" : "Pause endpoint"}
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Delete, after typing the endpoint's name: it can't be undone, and its waiting deliveries are
// cancelled. Its history stays.
function DeleteEndpoint({ endpoint }: { endpoint: Endpoint }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const name = endpointName(endpoint);

  async function run() {
    setBusy(true);
    try {
      const { cancelled_deliveries } = await apiRequest<{ cancelled_deliveries: number }>(
        "DELETE",
        `/api/endpoints/${endpoint.id}`,
      );
      toast(
        cancelled_deliveries > 0
          ? `${name} deleted, and ${cancelled_deliveries.toLocaleString("en")} waiting ${cancelled_deliveries === 1 ? "delivery" : "deliveries"} cancelled`
          : `${name} deleted`,
      );
      queryClient.invalidateQueries({ queryKey: ["endpoints"] });
      queryClient.invalidateQueries({ queryKey: ["deliveries"] });
      queryClient.invalidateQueries({ queryKey: ["onboarding"] });
      router.push("/endpoints");
    } catch (err) {
      toast(err instanceof RequestError ? err.message : "That didn't work. Try again.");
      setBusy(false);
    }
  }

  return (
    <Dialog onOpenChange={() => setTyped("")}>
      <DialogTrigger asChild>
        <Button variant="danger">
          <Trash2 aria-hidden />
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Delete ${name}?`}
        description="This can't be undone. Nothing more is sent to it, and its waiting deliveries are cancelled. Its delivery history stays."
      >
        <Field label={`Type ${name} to confirm`}>
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="danger" onClick={run} disabled={typed !== name || busy}>
            {busy ? "Deleting…" : "Delete endpoint"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
