import { RequestError } from "@/lib/browser-api";

// Reading the Create and Edit endpoint form, and placing the API's complaints under its fields.
// Apart from EndpointFields.tsx (the fields themselves), since a file that exports a component
// should export only components, or hot reload can't keep its state.

// The problems to show, under the field they belong to; "form" for anything else.
export type FieldErrors = Partial<
  Record<"url" | "description" | "subscriptions" | "limits" | "form", string>
>;

export function readEndpointForm(form: FormData) {
  return {
    url: String(form.get("url")).trim(),
    description: String(form.get("description")).trim(),
    subscriptions: String(form.get("subscriptions"))
      .split(/[\s,]+/)
      .filter(Boolean),
    rate_limit_per_s: Number(form.get("rate_limit_per_s")),
    concurrency_limit: Number(form.get("concurrency_limit")),
  };
}

// Puts each of the API's complaints under its field. Validation errors name their field in path
// ("url", "subscriptions.0"); a URL the API won't send to (a private address) comes as its own code.
export function toFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof RequestError)) {
    return { form: "Something went wrong. Try again." };
  }
  if (error.code === "endpoint_url_not_allowed") {
    return { url: `${error.message}. Use a public https:// address.` };
  }
  const errors: FieldErrors = {};
  for (const { path, message } of error.details) {
    const field = path.split(".")[0];
    if (field === "url" || field === "description" || field === "subscriptions") {
      errors[field] ??= message;
    } else {
      errors.limits ??= `${field === "rate_limit_per_s" ? "Rate limit" : "Sent at once"}: ${message}`;
    }
  }
  return error.details.length > 0 ? errors : { form: error.message };
}
