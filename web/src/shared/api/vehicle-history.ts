import { api, unwrap } from "./http";
import type { VehiclePosition } from "./types";

export const fetchVehicleHistory = async (
  vehicleId: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<VehiclePosition[]> =>
  unwrap(
    "vehicle history",
    await api.GET("/vehicles/{vehicle_id}", {
      params: { path: { vehicle_id: vehicleId }, query: { limit: options.limit } },
      signal: options.signal,
    }),
    { nullOn404: true },
  ) ?? [];
