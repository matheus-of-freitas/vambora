import { isAbort, offlineLineRealtime } from "@/shared/lib/offline";
import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type RouteSummary = Schemas["RouteDTO"];
export type LineRealtime = Schemas["LineRealtimeDTO"];

export const fetchLineRealtime = async (
  shortName: string,
  options: { freshSeconds?: number; signal?: AbortSignal } = {},
): Promise<LineRealtime | null> => {
  try {
    return unwrap(
      "line realtime",
      await api.GET("/lines/{short_name}/realtime", {
        params: {
          path: { short_name: shortName },
          query: { fresh_seconds: options.freshSeconds },
        },
        signal: options.signal,
      }),
      { nullOn404: true },
    );
  } catch (err) {
    if (isAbort(err)) throw err;
    // Offline: line metadata from the bundle, no live vehicles.
    const offline = await offlineLineRealtime(shortName);
    if (offline) return offline;
    throw err;
  }
};
