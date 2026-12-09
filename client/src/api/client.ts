export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details: string[] = [],
  ) {
    super(message);
  }
}

/** Calls the JSON API. Pass FormData as the body for file uploads. */
export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { method = 'GET', body } = options;
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = Array.isArray(data.details) ? data.details.map(String) : [];
    const err = new ApiError(res.status, data.error ?? `Request failed (${res.status})`, details);
    if (res.status === 401) window.dispatchEvent(new CustomEvent('auth:expired'));
    throw err;
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.details.length ? `${err.message}: ${err.details.join(' ')}` : err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
