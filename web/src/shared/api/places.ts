import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export type PlaceResult = Schemas["PlaceDTO"];

/**
 * Address search (OpenStreetMap Nominatim via the backend). Call on an
 * explicit submit only: the upstream forbids search-as-you-type.
 */
export const searchPlaces = async (
  query: string,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<PlaceResult[]> =>
  unwrap(
    "places/search",
    await api.GET("/places/search", {
      params: { query: { q: query, limit: options.limit } },
      signal: options.signal,
    }),
  );
