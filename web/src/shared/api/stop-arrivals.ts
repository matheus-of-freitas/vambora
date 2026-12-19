import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type ScheduledArrival = Schemas["ArrivalDTO"];

export const fetchStopArrivals = async (
  stopId: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<ScheduledArrival[]> =>
  unwrap(
    "stops/{id}/arrivals",
    await api.GET("/stops/{stop_id}/arrivals", {
      params: { path: { stop_id: stopId }, query: { limit: options.limit } },
      signal: options.signal,
    }),
  );
