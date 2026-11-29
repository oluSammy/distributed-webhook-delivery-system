"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Compass } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import {
  isOnboardingStep,
  ONBOARDING_STEPS,
  type OnboardingStep,
  onboardingHref,
} from "@/lib/onboarding";
import { onboardingQuery } from "@/lib/queries";

// What the guide says on each step's page: what to do there, once done, and the step's name when
// it's the next one.
const text: Record<OnboardingStep, { todo: string; done: string; next: string }> = {
  event_type: {
    todo: "Add the event types your code will send, in the box below. This is where you add or remove them later.",
    done: "Event type added.",
    next: "Register an event type",
  },
  endpoint: {
    todo: "Click Create endpoint and enter the URL that should receive your webhooks. Every endpoint is listed on this page.",
    done: "Endpoint created.",
    next: "Create an endpoint",
  },
  delivered: {
    todo: "Click Send test event and watch the answer come back. Each endpoint has a page like this one, with its recent deliveries and health.",
    done: "Your test webhook arrived.",
    next: "Send a test",
  },
  api_key: {
    todo: "Click Create key. You'll see the key once, with the command that sends your first event. Your keys are listed and revoked on this page.",
    done: "API key created. You're all set.",
    next: "Create an API key",
  },
};

export function OnboardingGuide() {
  const param = useSearchParams().get("onboarding");
  const step = isOnboardingStep(param) ? param : null;
  const { data } = useQuery({
    ...onboardingQuery(),
    enabled: step !== null,
    refetchInterval: (query) => (step && !query.state.data?.steps[step] ? 3000 : false),
  });
  if (!step || !data) {
    return null;
  }

  const done = data.steps[step];
  const next = ONBOARDING_STEPS.find((s) => !data.steps[s]);
  const nextHref = next ? onboardingHref(next, data) : null;

  return (
    <div data-guide-step={done ? undefined : step}>
      <Banner
        tone="info"
        icon={done ? Check : Compass}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <Link href="/">{next ? "Back to checklist" : "Back to Overview"}</Link>
            </Button>
            {done && nextHref && (
              <Button size="sm" variant="primary" asChild>
                <Link href={nextHref}>
                  Next
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            )}
          </div>
        }
      >
        <p className="text-small text-fg-3">
          Getting started · step {ONBOARDING_STEPS.indexOf(step) + 1} of 4
        </p>
        <p>
          {done ? text[step].done : text[step].todo}
          {done && next && ` Next: ${text[next].next.toLowerCase()}.`}
        </p>
      </Banner>
    </div>
  );
}
