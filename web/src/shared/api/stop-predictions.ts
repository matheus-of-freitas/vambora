import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type ArrivalPrediction = Schemas["PredictionDTO"];

export const fetchStopPredictions = async (
  stopId: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<ArrivalPrediction[]> =>
  unwrap(
    "stops/{id}/predictions",
    await api.GET("/stops/{stop_id}/predictions", {
      params: { path: { stop_id: stopId }, query: { limit: options.limit } },
      signal: options.signal,
    }),
  );
