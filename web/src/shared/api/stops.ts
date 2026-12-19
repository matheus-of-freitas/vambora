import { isAbort, offlineNearbyStops } from "@/shared/lib/offline";
import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type Stop = Schemas["StopDTO"];

export interface FetchNearbyStopsParams {
  lat: number;
  lon: number;
  radiusM?: number;
  limit?: number;
  signal?: AbortSignal;
}

export const fetchNearbyStops = async (params: FetchNearbyStopsParams): Promise<Stop[]> => {
  try {
    return unwrap(
      "stops/nearby",
      await api.GET("/stops/nearby", {
        params: {
          query: {
            lat: params.lat,
            lon: params.lon,
            radius_m: params.radiusM,
            limit: params.limit,
          },
        },
        signal: params.signal,
      }),
    );
  } catch (err) {
    if (isAbort(err)) throw err;
    // Offline: nearest stops from the bundle (empty list is acceptable).
    return offlineNearbyStops(params.lat, params.lon, params.radiusM ?? 500, params.limit ?? 200);
  }
};
