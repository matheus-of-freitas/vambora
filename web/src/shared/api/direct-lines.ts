import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type DirectLine = Schemas["DirectLineDTO"];

export interface LatLon {
  lat: number;
  lon: number;
}

export const fetchDirectLines = async (
  from: LatLon,
  to: LatLon,
  options: { radiusM?: number; signal?: AbortSignal } = {},
): Promise<DirectLine[]> =>
  unwrap(
    "trips/direct",
    await api.GET("/trips/direct", {
      params: {
        query: {
          from_lat: from.lat,
          from_lon: from.lon,
          to_lat: to.lat,
          to_lon: to.lon,
          radius_m: options.radiusM,
        },
      },
      signal: options.signal,
    }),
  );
