export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details: { path: string; message: string }[] = [],
    readonly status = 0, // the HTTP status, when there was an answer
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) {
    window.location.assign("/sign-in?error=expired");
    throw new RequestError("Signed out", "unauthorized", [], 401);
  }
  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string; details?: { path: string; message: string }[] };
  };
  if (!response.ok) {
    throw new RequestError(
      data.error?.message ?? "That didn't work. Try again.",
      data.error?.code ?? "unknown",
      data.error?.details,
      response.status,
    );
  }
  return data as T;
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>("POST", path, body);
}

// A read from the browser, for React Query's queries (lib/queries.ts).
export function apiGetJson<T>(path: string): Promise<T> {
  return apiRequest<T>("GET", path);
}
