import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import type { Endpoint } from "@/lib/endpoints";
import type { FieldErrors } from "./endpoint-form";
import { SubscriptionPicker } from "./SubscriptionPicker";

// An endpoint's fields, for Create (empty, with the defaults) and Edit (filled in). Uncontrolled:
// the browser keeps what's typed, and readEndpointForm reads it on submit.
export function EndpointFields({ errors, endpoint }: { errors: FieldErrors; endpoint?: Endpoint }) {
  return (
    <>
      <Field
        label="URL"
        error={errors.url}
        help="Must be https:// and reachable from the internet."
      >
        {(control) => (
          <Input
            {...control}
            name="url"
            type="url"
            required
            defaultValue={endpoint?.url}
            placeholder="https://example.com/webhooks"
            className="font-mono"
          />
        )}
      </Field>
      <Field
        label="Description"
        error={errors.description}
        help="Shown in lists instead of the URL."
      >
        {(control) => (
          <Input
            {...control}
            name="description"
            defaultValue={endpoint?.description}
            placeholder="Billing service"
          />
        )}
      </Field>
      <SubscriptionPicker initial={endpoint?.subscriptions ?? ["*"]} error={errors.subscriptions} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Rate limit (per second)" help="1–10,000">
          {(control) => (
            <Input
              {...control}
              name="rate_limit_per_s"
              type="number"
              min={1}
              max={10000}
              defaultValue={endpoint?.rate_limit_per_s ?? 50}
            />
          )}
        </Field>
        <Field label="Sent at once" help="1–100">
          {(control) => (
            <Input
              {...control}
              name="concurrency_limit"
              type="number"
              min={1}
              max={100}
              defaultValue={endpoint?.concurrency_limit ?? 5}
            />
          )}
        </Field>
      </div>
      {(errors.limits || errors.form) && (
        <p role="alert" className="text-small text-dead">
          {errors.limits ?? errors.form}
        </p>
      )}
    </>
  );
}
