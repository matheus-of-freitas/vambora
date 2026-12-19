import { api, unwrap } from "./http";
import type { Schemas } from "./openapi";

export interface LatLon {
  lat: number;
  lon: number;
}

// Generated from the backend OpenAPI schema (see openapi.ts / `pnpm gen:api`).
export type TripLeg = Schemas["LegDTO"];
export type Connection = Schemas["ConnectionDTO"];
export type Itinerary = Schemas["ItineraryDTO"];

// Refinement of the backend's `kind: string` (the ConnectionKind enum's
// serialized values) — purely for ergonomic comparisons in the UI.
export type ConnectionKind = "INTERLINE" | "TIGHT" | "OK";

export interface PlanTripRequest {
  origin: LatLon;
  destination: LatLon;
  departAt?: string;
  maxItineraries?: number;
}

export const planTrip = async (
  req: PlanTripRequest,
  options: { signal?: AbortSignal } = {},
): Promise<Itinerary[]> =>
  unwrap(
    "trip plan",
    await api.POST("/trips/plan", {
      body: {
        origin: req.origin,
        destination: req.destination,
        depart_at: req.departAt ?? null,
        max_itineraries: req.maxItineraries ?? 3,
      },
      signal: options.signal,
    }),
  );
