import { getBundle } from "@/shared/storage/bundle";
import { api, unwrap } from "./http";

// GeoJSON FeatureCollection of LineStrings, one per distinct shape on the line.
// The backend's LineStringCollectionDTO must stay assignable to this (checked
// by `unwrap`'s return below), so a contract drift fails `pnpm typecheck`.
export type ShapeFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.LineString,
  Record<string, string>
>;

const shapeFromBundle = async (shortName: string): Promise<ShapeFeatureCollection | null> => {
  const bundle = await getBundle();
  const polylines = bundle?.line_shapes[shortName];
  if (!polylines || polylines.length === 0) return null;
  return {
    type: "FeatureCollection",
    features: polylines.map((coords) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: {},
    })),
  };
};

export const fetchLineShape = async (
  shortName: string,
  options: { signal?: AbortSignal } = {},
): Promise<ShapeFeatureCollection | null> => {
  try {
    return unwrap(
      "line shape",
      await api.GET("/lines/{short_name}/shape", {
        params: { path: { short_name: shortName } },
        signal: options.signal,
      }),
      { nullOn404: true },
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    // Network failed — serve the route geometry from the offline bundle.
    const offline = await shapeFromBundle(shortName);
    if (offline) return offline;
    throw err;
  }
};
