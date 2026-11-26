"use client";

import { CloudOff, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Problem } from "@/components/Problem";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";

// How often to check whether the service is back, while it's unreachable.
const RETRY_SECONDS = 15;

type Cause = "checking" | "unreachable" | "crash";

// When a page fails to load. In production Next.js hides a server error's details from the
// browser, so the page asks the service itself: /api/me answering means the service is up and this
// page hit a bug; no answer (or a 5xx) means the service can't be reached right now. A 401 means
// the session ended, so it goes to sign in.
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const [cause, setCause] = useState<Cause>("checking");

  useEffect(() => {
    console.error(error);
  }, [error]);

  const check = useCallback(async (): Promise<Cause> => {
    try {
      const response = await fetch("/api/me", { cache: "no-store" });
      if (response.status === 401) {
        window.location.assign("/sign-in?error=expired");
        return "checking";
      }
      return response.ok ? "crash" : "unreachable";
    } catch {
      return "unreachable";
    }
  }, []);

  useEffect(() => {
    check().then(setCause);
  }, [check]);

  if (cause === "checking") {
    return (
      <Problem icon={CloudOff} title="This page couldn't load" actions={null}>
        Checking whether the service is answering…
      </Problem>
    );
  }
  if (cause === "unreachable") {
    return <Unreachable check={check} retry={retry} />;
  }
  return <Crash error={error} />;
}

// The service didn't answer. It's checked again every 15 seconds; once it answers, the page tries
// to load again by itself. Webhooks keep being sent meanwhile: that's the service's job, not this
// page's.
function Unreachable({ check, retry }: { check: () => Promise<Cause>; retry: () => void }) {
  const [left, setLeft] = useState(RETRY_SECONDS);
  const [busy, setBusy] = useState(false);

  const tryNow = useCallback(async () => {
    setBusy(true);
    let cause: Cause;
    try {
      cause = await check();
    } finally {
      setBusy(false);
    }
    if (cause === "crash") {
      // The service answers again: load the page again. If it fails once more, this error page
      // comes back and checks afresh.
      retry();
    } else {
      setLeft(RETRY_SECONDS);
    }
  }, [check, retry]);

  useEffect(() => {
    const tick = setInterval(() => setLeft((seconds) => seconds - 1), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (left <= 0 && !busy) {
      tryNow();
    }
  }, [left, busy, tryNow]);

  return (
    <Problem
      icon={CloudOff}
      title="We can't reach the service right now"
      actions={
        <Button variant="primary" onClick={tryNow} disabled={busy}>
          {busy ? "Retrying…" : "Retry now"}
        </Button>
      }
    >
      <p>
        The dashboard couldn't load fresh data. It keeps trying by itself, or you can retry now.
      </p>
      <p className="mt-3 text-small text-fg-3 tabular-nums">
        {busy ? "Checking…" : `Next automatic retry in ${Math.max(left, 0)} s.`}
      </p>
      <p className="mt-3 text-small text-fg-3">
        This doesn't mean deliveries have stopped: webhooks are sent by the service, not this page.
        If it lasts, check your network or VPN.
      </p>
    </Problem>
  );
}

// The service answers, so this page hit a bug. The digest matches the line in the server's logs,
// so it's the reference to report.
function Crash({ error }: { error: unknown }) {
  const reference =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : null;
  return (
    <Problem
      icon={TriangleAlert}
      title="This page hit an error"
      actions={
        <>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload page
          </Button>
          <Button asChild>
            <Link href="/">Back to Overview</Link>
          </Button>
        </>
      }
    >
      <p>
        Something broke while showing this page. It's on our side, not yours. Reloading usually
        fixes it. Nothing you were doing was lost: actions only run when you confirm them.
      </p>
      {reference && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-small text-fg-3">
          If it keeps happening, mention this reference:{" "}
          <code className="font-mono text-fg-2">{reference}</code>
          <CopyButton value={reference} label="Copy reference" />
        </p>
      )}
    </Problem>
  );
}
