import { isAbort, offlineStop } from "@/shared/lib/offline";
import { api, unwrap } from "./http";
import type { Stop } from "./stops";

export const fetchStop = async (
  stopId: string,
  options: { signal?: AbortSignal } = {},
): Promise<Stop | null> => {
  try {
    return unwrap(
      "stops/{id}",
      await api.GET("/stops/{stop_id}", {
        params: { path: { stop_id: stopId } },
        signal: options.signal,
      }),
      { nullOn404: true },
    );
  } catch (err) {
    if (isAbort(err)) throw err;
    const offline = await offlineStop(stopId);
    if (offline) return offline;
    throw err;
  }
};
