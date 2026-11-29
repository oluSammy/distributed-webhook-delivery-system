"use client";

import { useQuery } from "@tanstack/react-query";
import { Ban, ChevronRight, CirclePause, Gauge } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { DeliveryState } from "@/components/DeliveryState";
import { EndpointState } from "@/components/EndpointState";
// import { FindById } from "@/components/FindById";
import { LocalTime } from "@/components/LocalTime";
import { NextAttempt } from "@/components/NextAttempt";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { ShortId } from "@/components/ui/ShortId";
import { Table, Td, Th } from "@/components/ui/Table";
import { Tab, TabList, TabPanel, Tabs } from "@/components/ui/Tabs";
import { Tag } from "@/components/ui/Tag";
import { endpointName, successRate } from "@/lib/endpoints";
import { endpointHealthQuery, endpointQuery, endpointRecentQuery } from "@/lib/queries";
import { EditEndpoint } from "./EditEndpoint";
import { EndpointActions, PauseOrResume } from "./EndpointActions";
import { HealthPanel } from "./HealthPanel";
import { ProbeWhen } from "./ProbeWhen";
import { SecretsPanel } from "./SecretsPanel";

// One endpoint: header and actions, the banners (from its live health, when that can be read), and
// the tabs. The page prefetched the endpoint and its recent deliveries on the server.
export function EndpointView({ id }: { id: string }) {
  const { data: endpoint } = useQuery(endpointQuery(id));
  const { data: recent } = useQuery(endpointRecentQuery(id));
  const { data: health } = useQuery(endpointHealthQuery(id));
  if (!endpoint || !recent) {
    return null; // only if the prefetch was dropped; the page's own skeleton covered loading
  }
  const limiter = health?.limiter ?? null;
  const name = endpointName(endpoint);

  return (
    <>
      <header className="flex flex-wrap items-start gap-3 border-b border-line pt-1 pb-4">
        <div className="mr-auto flex min-w-0 flex-col gap-2">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-small text-fg-3">
            <Link href="/endpoints" className="text-fg-2 hover:underline">
              Endpoints
            </Link>
            <ChevronRight aria-hidden className="size-3.5" />
            <span aria-current="page">{name}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-headline font-semibold tracking-tight">{name}</h1>
            <EndpointState state={endpoint.state} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-fg-3">
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="truncate font-mono text-caption">{endpoint.url}</span>
              <CopyButton value={endpoint.url} label="Copy URL" />
            </span>
            <span>
              Created <LocalTime iso={endpoint.created_at} />
            </span>
            <span className="inline-flex items-center gap-1">
              ID <ShortId id={endpoint.id} label="endpoint id" />
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ThemeSwitch />
          {/* <FindById /> */}
          <EndpointActions endpoint={endpoint} />
        </div>
      </header>

      {endpoint.state === "disabled" && (
        <Banner tone="dis" icon={Ban}>
          <strong>Disabled by the circuit breaker.</strong> Too many deliveries failed, so sending
          stopped and new deliveries wait.{" "}
          {health?.probe_at ? (
            <>
              A test delivery <ProbeWhen iso={health.probe_at} />: if it succeeds, sending starts
              again by itself.
            </>
          ) : (
            "A test delivery goes out now and then: when one succeeds, sending starts again by itself."
          )}{" "}
          There's no manual enable: fix the receiver and the test picks it up.
        </Banner>
      )}
      {endpoint.state === "paused" && (
        <Banner
          tone="pause"
          icon={CirclePause}
          action={<PauseOrResume endpoint={endpoint} size="sm" variant="primary" />}
        >
          <strong>Paused.</strong> Nothing is sent until you resume it. New deliveries wait, using
          up no attempts.
        </Banner>
      )}
      {endpoint.state === "active" && health?.health === "degraded" && limiter && (
        <Banner tone="fail" icon={Gauge}>
          {limiter.throttled_until ? (
            <>
              <strong>
                Throttled until <LocalTime iso={limiter.throttled_until} />.
              </strong>{" "}
              The endpoint asked us to slow down (429), so sending is at{" "}
              {limiter.current_rate_per_s.toLocaleString("en")} of{" "}
              {limiter.rate_limit_per_s.toLocaleString("en")} per second, and speeds up again
              gradually.
            </>
          ) : (
            <>
              <strong>Failing often.</strong> {limiter.recent_failures} of {limiter.recent_attempts}{" "}
              attempts failed in the last 10 minutes. Failed deliveries are retried.
            </>
          )}
        </Banner>
      )}

      <Tabs defaultValue="overview">
        <TabList label="Endpoint sections">
          <Tab value="overview">Overview</Tab>
          <Tab value="health">Health</Tab>
          <Tab value="settings">Settings</Tab>
          <Tab value="secrets">Secrets</Tab>
        </TabList>
        <TabPanel value="overview" className="flex flex-col gap-5">
          <section
            aria-label="Last 24 hours"
            className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]"
          >
            <Fact label="Success, last 24 h">{successRate(endpoint) ?? "—"}</Fact>
            <Fact label="Arrived">{endpoint.deliveries_24h.succeeded.toLocaleString("en")}</Fact>
            <Fact label="Died">{endpoint.deliveries_24h.dead.toLocaleString("en")}</Fact>
            <Fact label="Still being retried">
              {endpoint.deliveries_24h.pending.toLocaleString("en")}
            </Fact>
          </section>
          <Card aria-labelledby="config-h">
            <h2 id="config-h" className="mb-3 text-heading font-semibold">
              Configuration
            </h2>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              <dt className="text-fg-2">Subscriptions</dt>
              <dd className="flex flex-wrap gap-1.5">
                {endpoint.subscriptions.map((pattern) => (
                  <Tag key={pattern}>{pattern}</Tag>
                ))}
              </dd>
              <dt className="text-fg-2">Rate limit</dt>
              <dd className="tabular-nums">
                {endpoint.rate_limit_per_s.toLocaleString("en")} per second
              </dd>
              <dt className="text-fg-2">Sent at once</dt>
              <dd className="tabular-nums">{endpoint.concurrency_limit}</dd>
            </dl>
          </Card>
          <Card aria-labelledby="recent-h">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="recent-h" className="text-heading font-semibold">
                Recent deliveries
              </h2>
              <Button size="sm" asChild>
                <Link href={`/deliveries?endpoint_id=${endpoint.id}`}>View all</Link>
              </Button>
            </div>
            {recent.deliveries.length === 0 ? (
              <p className="text-fg-2">
                None yet. Send a test event, or wait for an event that matches its subscriptions.
              </p>
            ) : (
              <Table label="Recent deliveries">
                <thead>
                  <tr>
                    <Th>Created</Th>
                    <Th>Event type</Th>
                    <Th>State</Th>
                    <Th align="right">Attempts</Th>
                    <Th>Last status or error</Th>
                    <Th>Next attempt</Th>
                    <Th align="right">
                      <span className="sr-only">Open</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {recent.deliveries.map((delivery) => (
                    <tr key={delivery.id}>
                      <Td>
                        <LocalTime iso={delivery.created_at} />
                      </Td>
                      <Td>
                        <Tag>{delivery.event_type ?? "unknown"}</Tag>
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
                      <Td>
                        <NextAttempt delivery={delivery} />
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
            )}
          </Card>
        </TabPanel>
        <TabPanel value="health">
          <HealthPanel endpointId={endpoint.id} />
        </TabPanel>
        <TabPanel value="settings">
          <EditEndpoint endpoint={endpoint} />
        </TabPanel>
        <TabPanel value="secrets">
          <SecretsPanel endpointId={endpoint.id} />
        </TabPanel>
      </Tabs>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card className="px-4 py-3.5">
      <p className="text-small text-fg-2">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{children}</p>
    </Card>
  );
}
