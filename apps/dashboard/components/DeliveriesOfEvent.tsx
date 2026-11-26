import Link from "next/link";
import { DeliveryState } from "@/components/DeliveryState";
import { Button } from "@/components/ui/Button";
import { Table, Td, Th } from "@/components/ui/Table";
import type { Delivery } from "@/lib/deliveries";

// One event's deliveries, one per endpoint: the endpoint (to its page), the state, the attempts and
// the last status or error, and Open. On the event page, and on a delivery's page for the same
// event's other deliveries.
export function DeliveriesOfEvent({
  label,
  deliveries,
}: {
  label: string;
  deliveries: Delivery[];
}) {
  return (
    <Table label={label}>
      <thead>
        <tr>
          <Th>Endpoint</Th>
          <Th>State</Th>
          <Th align="right">Attempts</Th>
          <Th>Last status or error</Th>
          <Th align="right">
            <span className="sr-only">Open</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {deliveries.map((delivery) => (
          <tr key={delivery.id}>
            <Td>
              <Link
                href={`/endpoints/${delivery.endpoint_id}`}
                title={delivery.endpoint_url ?? undefined}
                className="font-medium hover:underline"
              >
                {delivery.endpoint_description || delivery.endpoint_url || "Deleted endpoint"}
              </Link>
            </Td>
            <Td>
              <DeliveryState delivery={delivery} />
            </Td>
            <Td align="right" className="tabular-nums">
              {delivery.attempt_count}
            </Td>
            <Td>
              <span className="font-mono text-caption">
                {delivery.last_status ?? delivery.last_error_kind ?? "—"}
              </span>
            </Td>
            <Td align="right">
              <Button size="sm" asChild>
                <Link href={`/deliveries/${delivery.id}`}>Open</Link>
              </Button>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
