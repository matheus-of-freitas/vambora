import { ApiError, api, apiBaseUrl, unwrap } from "./http";
import type { Schemas } from "./openapi";

// SnapshotLatest is a backend DTO (generated). The OfflineBundle below is NOT
// an OpenAPI schema — it's the gzipped JSON blob the bundle endpoint streams,
// so it stays hand-defined.
export type SnapshotLatest = Schemas["SnapshotLatestDTO"];

export interface BundleRoute {
  route_id: string;
  short_name: string;
  long_name: string;
  color: string | null;
}

export interface BundleStop {
  stop_id: string;
  name: string;
  code: string | null;
  lat: number;
  lon: number;
}

export interface OfflineBundle {
  meta: {
    version: string;
    feed_version: string;
    generated_at: string;
    route_count: number;
    stop_count: number;
  };
  routes: BundleRoute[];
  stops: BundleStop[];
  // short_name -> list of polylines; each polyline is [lon, lat] pairs.
  line_shapes: Record<string, [number, number][][]>;
  headways: Record<string, number>;
  // stop_id -> sorted serving line short_names (offline schedule substitute).
  stop_lines: Record<string, string[]>;
}

export const fetchSnapshotLatest = async (
  options: { signal?: AbortSignal } = {},
): Promise<SnapshotLatest | null> =>
  unwrap("snapshots/latest", await api.GET("/snapshots/latest", { signal: options.signal }), {
    nullOn404: true,
  });

// The bundle is a gzipped JSON blob (Content-Encoding: gzip, inflated by the
// browser), not an OpenAPI DTO, so it's fetched directly and validated here.
export const fetchBundle = async (
  url: string,
  options: { signal?: AbortSignal } = {},
): Promise<OfflineBundle> => {
  const response = await fetch(`${apiBaseUrl()}${url}`, { signal: options.signal });
  if (!response.ok) throw new ApiError("snapshot bundle", response.status);
  const body: unknown = await response.json();
  if (!isOfflineBundle(body))
    throw new ApiError("snapshot bundle", response.status, "malformed bundle");
  return body;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Structural check of the bundle's top level before it's cached offline. */
export const isOfflineBundle = (v: unknown): v is OfflineBundle =>
  isRecord(v) &&
  isRecord(v.meta) &&
  typeof v.meta.version === "string" &&
  Array.isArray(v.routes) &&
  Array.isArray(v.stops) &&
  isRecord(v.line_shapes) &&
  isRecord(v.headways) &&
  isRecord(v.stop_lines);
