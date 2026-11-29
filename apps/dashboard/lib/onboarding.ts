// GET /api/onboarding: how far the workspace is through getting started.
export type Onboarding = {
  steps: { event_type: boolean; endpoint: boolean; delivered: boolean; api_key: boolean };
  event_type: string | null; // the first registered type, for the curl example
  endpoint_id: string | null; // the first endpoint, to send a test to
};

export function onboardingDone(onboarding: Onboarding): boolean {
  return Object.values(onboarding.steps).every(Boolean);
}

export type OnboardingStep = keyof Onboarding["steps"];

// The steps in the checklist's order.
export const ONBOARDING_STEPS: OnboardingStep[] = [
  "event_type",
  "endpoint",
  "delivered",
  "api_key",
];

export function isOnboardingStep(value: string | null): value is OnboardingStep {
  return ONBOARDING_STEPS.includes(value as OnboardingStep);
}

export function onboardingHref(step: OnboardingStep, onboarding: Onboarding): string | null {
  switch (step) {
    case "event_type":
      return "/settings/event-types?onboarding=event_type";
    case "endpoint":
      return "/endpoints?onboarding=endpoint";
    case "delivered":
      return onboarding.endpoint_id
        ? `/endpoints/${onboarding.endpoint_id}?onboarding=delivered`
        : null;
    case "api_key":
      return "/settings/api-keys?onboarding=api_key";
  }
}
