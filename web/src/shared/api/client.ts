import { api, unwrap } from "./http";
import type { VehiclePosition } from "./types";

export interface FetchVehiclesParams {
  freshSeconds?: number;
  lineId?: string;
  signal?: AbortSignal;
}

export const fetchVehicles = async (params: FetchVehiclesParams = {}): Promise<VehiclePosition[]> =>
  unwrap(
    "vehicles",
    await api.GET("/vehicles", {
      params: { query: { fresh_seconds: params.freshSeconds, line_id: params.lineId } },
      signal: params.signal,
    }),
  );
