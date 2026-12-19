import type { Schemas } from "./openapi";

// Generated from the backend OpenAPI schema (see openapi.ts / `pnpm gen:api`).
export type DirectLine = Schemas["DirectLineDTO"];

export interface LatLon {
  lat: number;
  lon: number;
}

const baseUrl = (): string =>
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:8002";

export const fetchDirectLines = async (
  from: LatLon,
  to: LatLon,
  options: { radiusM?: number; signal?: AbortSignal } = {},
): Promise<DirectLine[]> => {
  const url = new URL(`${baseUrl()}/trips/direct`);
  url.searchParams.set("from_lat", String(from.lat));
  url.searchParams.set("from_lon", String(from.lon));
  url.searchParams.set("to_lat", String(to.lat));
  url.searchParams.set("to_lon", String(to.lon));
  if (options.radiusM !== undefined) url.searchParams.set("radius_m", String(options.radiusM));
  const response = await fetch(url, { signal: options.signal });
  if (!response.ok) throw new Error(`trips/direct: HTTP ${response.status}`);
  return (await response.json()) as DirectLine[];
};
