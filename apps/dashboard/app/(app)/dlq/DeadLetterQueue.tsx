"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, OctagonX, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LocalTime } from "@/components/LocalTime";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/Dialog";
import { Table, Td, Th } from "@/components/ui/Table";
import { Tag } from "@/components/ui/Tag";
import { useToast } from "@/components/ui/Toast";
import { apiPost } from "@/lib/browser-api";
import { type DeadDelivery, type DlqCounts, reasonLabel } from "@/lib/dlq";
import { dlqCountsQuery, dlqQuery } from "@/lib/queries";

// The API's limits for one bulk call: 100 chosen ids, or 1,000 matching ones.
const IDS_PER_CALL = 100;
const MATCHING_PER_CALL = 1000;

type Action = "redeliver" | "discard";

// "1 delivery", "37 deliveries".
function deliveryCount(count: number): string {
  return `${count.toLocaleString("en")} ${count === 1 ? "delivery" : "deliveries"}`;
}

function endpointLabel(row: DeadDelivery): string {
  return row.endpoint_description || row.endpoint_url || "Deleted endpoint";
}

// The dead-letter queue: reason chips, the table with checkboxes, and bulk Redeliver or Discard
// for the rows chosen or for everything matching the chosen reason. This part holds the state;
// the pieces below draw it.
export function DeadLetterQueue({ reason }: { reason: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(dlqQuery(reason));
  const { data: counts } = useQuery(dlqCountsQuery());
  const rows = list.data?.pages.flatMap((page) => page.deliveries) ?? [];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  // The row being redelivered on its own, so only its button waits.
  const [redelivering, setRedelivering] = useState<string | null>(null);

  // How many match the chosen reason (or all of them), from the counts.
  const matching = !counts
    ? rows.length
    : reason
      ? (counts.reasons.find((row) => row.reason === reason)?.count ?? 0)
      : counts.total;
  const chosen = allMatching ? matching : selected.size;
  const everyRowChosen = rows.length > 0 && rows.every((row) => selected.has(row.id));

  function toggle(id: string) {
    setAllMatching(false);
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  function toggleAllRows() {
    setAllMatching(false);
    setSelected(everyRowChosen ? new Set() : new Set(rows.map((row) => row.id)));
  }

  function clear() {
    setAllMatching(false);
    setSelected(new Set());
  }

  // After Redeliver or Discard: the queue's lists and counts (also the sidebar's) and the
  // deliveries (a redelivery is a new one) are fetched again where they're shown.
  function refreshQueue() {
    queryClient.invalidateQueries({ queryKey: ["dlq"] });
    queryClient.invalidateQueries({ queryKey: ["deliveries"] });
  }

  // One row's Redeliver: no confirmation, since nothing is lost: the dead one stays as history and
  // a new delivery starts. The page then renders again without it.
  async function redeliverOne(id: string) {
    setRedelivering(id);
    try {
      await apiPost(`/api/dlq/${id}/redeliver`);
      toast("Redelivered 1 delivery");
      setSelected((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      refreshQueue();
    } catch (error) {
      toast(error instanceof Error ? error.message : "That didn't work. Try again.");
    } finally {
      setRedelivering(null);
    }
  }

  async function confirm() {
    if (!confirming) {
      return;
    }
    setBusy(true);
    try {
      const done = await runBulk(
        confirming,
        allMatching ? { matching: reason } : { ids: [...selected] },
      );
      toast(`${confirming === "redeliver" ? "Redelivered" : "Discarded"} ${deliveryCount(done)}`);
      setConfirming(null);
      clear();
      refreshQueue();
    } catch (error) {
      toast(error instanceof Error ? error.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!counts || counts.total === 0) {
    return <EmptyQueue />;
  }
  return (
    <div className="flex flex-col gap-4">
      <ReasonChips counts={counts} reason={reason} />

      {chosen > 0 && (
        <ChosenBar
          chosen={chosen}
          offerAll={everyRowChosen && !allMatching && matching > rows.length}
          matching={matching}
          onChooseAll={() => setAllMatching(true)}
          onClear={clear}
          onAsk={setConfirming}
        />
      )}

      {rows.length === 0 ? (
        // Another reason still has dead deliveries (or the page would show the empty queue), but
        // not this one: its last ones were just redelivered or discarded.
        <div className="flex flex-col items-center gap-3 rounded-inset border border-line bg-card-2 py-10 text-center">
          <p className="text-fg-2">Nothing left in the queue for this reason.</p>
          <Button size="sm" onClick={() => router.push("/dlq")}>
            Show all {counts.total.toLocaleString("en")}
          </Button>
        </div>
      ) : (
        <>
          <Table label="Dead deliveries">
            <thead>
              <tr>
                <Th>
                  <input
                    type="checkbox"
                    aria-label="Choose every row shown"
                    checked={everyRowChosen}
                    onChange={toggleAllRows}
                    className="size-4.5 accent-accent"
                  />
                </Th>
                <Th>Died</Th>
                <Th>Event type</Th>
                <Th>Endpoint</Th>
                <Th>Reason</Th>
                <Th align="right">Attempts</Th>
                <Th>Last status or error</Th>
                <Th align="right">
                  <span className="sr-only">Open</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <DeadRow
                  key={row.id}
                  row={row}
                  chosen={allMatching || selected.has(row.id)}
                  onToggle={() => toggle(row.id)}
                  redelivering={redelivering === row.id}
                  canRedeliver={redelivering === null && !busy}
                  onRedeliver={() => redeliverOne(row.id)}
                />
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between gap-3 text-fg-3">
            <span className="tabular-nums">
              Showing {rows.length.toLocaleString("en")} of {matching.toLocaleString("en")} · newest
              first
            </span>
            {list.hasNextPage && (
              <Button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {list.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            )}
          </div>
        </>
      )}
      <p className="text-caption text-fg-3">
        Redeliver sends the same event to the same endpoint again, as a new delivery with a fresh
        set of attempts. Discard takes it out of this list and sends nothing. Either way it stays in
        the history.
      </p>

      <ConfirmBulk
        action={confirming}
        count={chosen}
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}

// Sends an action for the chosen ids, 100 per call, or for everything matching a reason (or all,
// with null), 1,000 per call until a call finds fewer, so none are left. One call at a time: each
// "matching" call takes the next ones still in the queue. Returns how many it did.
async function runBulk(
  action: Action,
  target: { ids: string[] } | { matching: string | null },
): Promise<number> {
  let done = 0;
  if ("matching" in target) {
    const filters = target.matching ? { reason: target.matching } : {};
    for (;;) {
      const { deliveries } = await apiPost<{ deliveries: unknown[] }>(`/api/dlq/${action}`, {
        ...filters,
        limit: MATCHING_PER_CALL,
      });
      done += deliveries.length;
      if (deliveries.length < MATCHING_PER_CALL) {
        return done;
      }
    }
  }
  for (let start = 0; start < target.ids.length; start += IDS_PER_CALL) {
    const { deliveries } = await apiPost<{ deliveries: unknown[] }>(`/api/dlq/${action}`, {
      ids: target.ids.slice(start, start + IDS_PER_CALL),
      limit: IDS_PER_CALL,
    });
    done += deliveries.length;
  }
  return done;
}

// A chip per reason, with its count; the address keeps the choice (?reason=).
function ReasonChips({ counts, reason }: { counts: DlqCounts; reason: string | null }) {
  const router = useRouter();
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">Filter by reason</legend>
      <Chip pressed={reason === null} count={counts.total} onClick={() => router.push("/dlq")}>
        All
      </Chip>
      {counts.reasons.map((row) => (
        <Chip
          key={row.reason}
          pressed={reason === row.reason}
          count={row.count}
          onClick={() => router.push(`/dlq?reason=${encodeURIComponent(row.reason)}`)}
        >
          {reasonLabel(row.reason)}
        </Chip>
      ))}
    </fieldset>
  );
}

// "3 chosen", with the offer to choose every match when the whole page is chosen, and the bulk
// buttons.
function ChosenBar({
  chosen,
  offerAll,
  matching,
  onChooseAll,
  onClear,
  onAsk,
}: {
  chosen: number;
  offerAll: boolean;
  matching: number;
  onChooseAll: () => void;
  onClear: () => void;
  onAsk: (action: Action) => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-inset border border-accent-line bg-accent-soft px-4 py-2.5"
    >
      <strong className="tabular-nums">{chosen.toLocaleString("en")} chosen</strong>
      {offerAll && (
        <Button size="sm" variant="ghost" onClick={onChooseAll}>
          Choose all {matching.toLocaleString("en")} matching
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onClear}>
        Clear
      </Button>
      <span className="ml-auto flex gap-2">
        <Button size="sm" onClick={() => onAsk("discard")}>
          Discard
        </Button>
        <Button size="sm" variant="primary" onClick={() => onAsk("redeliver")}>
          <RotateCcw aria-hidden />
          Redeliver
        </Button>
      </span>
    </div>
  );
}

function DeadRow({
  row,
  chosen,
  onToggle,
  redelivering,
  canRedeliver,
  onRedeliver,
}: {
  row: DeadDelivery;
  chosen: boolean;
  onToggle: () => void;
  redelivering: boolean;
  canRedeliver: boolean;
  onRedeliver: () => void;
}) {
  return (
    <tr>
      <Td>
        <input
          type="checkbox"
          aria-label={`Choose ${row.event_type} to ${endpointLabel(row)}`}
          checked={chosen}
          onChange={onToggle}
          className="size-4.5 accent-accent"
        />
      </Td>
      <Td>
        <LocalTime iso={row.finished_at} />
      </Td>
      <Td>
        <Tag>{row.event_type}</Tag>
      </Td>
      <Td>
        <span title={row.endpoint_url ?? undefined}>{endpointLabel(row)}</span>
      </Td>
      <Td>
        <Badge tone="dead" icon={OctagonX}>
          {reasonLabel(row.failure_reason)}
        </Badge>
      </Td>
      <Td align="right" className="tabular-nums">
        {row.attempt_count}
      </Td>
      <Td>
        <span className="font-mono text-caption">
          {row.last_status ?? row.last_error_kind ?? "—"}
        </span>
      </Td>
      <Td align="right">
        <span className="inline-flex gap-1.5">
          <Button size="sm" asChild>
            <Link href={`/deliveries/${row.id}`}>Open</Link>
          </Button>
          <Button
            size="sm"
            onClick={onRedeliver}
            disabled={!canRedeliver}
            aria-label={`Redeliver ${row.event_type} to ${endpointLabel(row)}`}
          >
            {redelivering ? "Redelivering…" : "Redeliver"}
          </Button>
        </span>
      </Td>
    </tr>
  );
}

// "Redeliver 37 deliveries?", saying what happens, with the count on the button.
function ConfirmBulk({
  action,
  count,
  busy,
  onConfirm,
  onCancel,
}: {
  action: Action | null;
  count: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const verb = action === "redeliver" ? "Redeliver" : "Discard";
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && onCancel()}>
      {action && (
        <DialogContent
          title={`${verb} ${deliveryCount(count)}?`}
          description={
            action === "redeliver"
              ? "Each starts again as a new delivery of the same event to the same endpoint, with a fresh set of attempts."
              : "They leave the dead-letter queue and nothing is sent. They stay in the history."
          }
        >
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button>Keep them</Button>
            </DialogClose>
            <Button
              variant={action === "discard" ? "danger" : "primary"}
              onClick={onConfirm}
              disabled={busy}
            >
              {busy ? "Working…" : `${verb} ${count.toLocaleString("en")}`}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

function EmptyQueue() {
  return (
    <Card className="flex flex-col items-center gap-2 py-12 text-center">
      <Inbox aria-hidden className="size-6 text-fg-3" />
      <h2 className="text-heading font-semibold">Nothing in the dead-letter queue</h2>
      <p className="max-w-md text-fg-2">
        Every delivery either succeeded or is still being retried. Deliveries land here only when we
        give up on them.
      </p>
    </Card>
  );
}
