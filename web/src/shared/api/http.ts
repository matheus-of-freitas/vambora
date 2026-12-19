import createClient from "openapi-fetch";

import type { paths } from "./schema";

/**
 * The one typed HTTP client for the backend.
 *
 * `paths` is generated from the backend's OpenAPI schema (`pnpm gen:api`), so
 * every call is checked at compile time: the path must exist, path/query
 * params and request bodies must match their DTOs, and `data` is typed with
 * the response DTO. A backend contract change surfaces as a `pnpm typecheck`
 * error instead of a runtime surprise.
 */
export const apiBaseUrl = (): string =>
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:8002";

export const api = createClient<paths>({
  baseUrl: apiBaseUrl(),
  // Resolve fetch per call (not at import time) so tests can stub it.
  fetch: (request) => globalThis.fetch(request),
});

/** Non-2xx response from the backend. */
export class ApiError extends Error {
  constructor(
    readonly endpoint: string,
    readonly status: number,
    readonly detail?: string,
  ) {
    super(detail ?? `${endpoint}: HTTP ${status}`);
    this.name = "ApiError";
  }
}

const detailOf = (error: unknown): string | undefined => {
  if (typeof error === "object" && error !== null && "detail" in error) {
    const d = (error as { detail: unknown }).detail;
    if (typeof d === "string") return d;
  }
  return undefined;
};

/**
 * Unwrap an openapi-fetch result: the typed body on 2xx, `null` on 404 when
 * `nullOn404` is set, otherwise throw an `ApiError`.
 */
export function unwrap<T>(
  endpoint: string,
  result: { data?: T; error?: unknown; response: Response },
): T;
export function unwrap<T>(
  endpoint: string,
  result: { data?: T; error?: unknown; response: Response },
  options: { nullOn404: true },
): T | null;
export function unwrap<T>(
  endpoint: string,
  result: { data?: T; error?: unknown; response: Response },
  options: { nullOn404?: boolean } = {},
): T | null {
  const { response } = result;
  if (response.status === 404 && options.nullOn404) return null;
  if (!response.ok || result.data === undefined) {
    throw new ApiError(endpoint, response.status, detailOf(result.error));
  }
  return result.data;
}
