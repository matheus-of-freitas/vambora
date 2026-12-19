import type { AlertRule } from "@/shared/api/alerts";
import type { DirectLine } from "@/shared/api/direct-lines";
import type { LineRealtime } from "@/shared/api/line-realtime";
import type { OfflineBundle, SnapshotLatest } from "@/shared/api/snapshot";
import type { ScheduledArrival } from "@/shared/api/stop-arrivals";
import type { ArrivalPrediction } from "@/shared/api/stop-predictions";
import type { Stop } from "@/shared/api/stops";
import type { Connection, Itinerary, TripLeg } from "@/shared/api/trip-plan";
import type { VehiclePosition } from "@/shared/api/types";

export const stop = (over: Partial<Stop> = {}): Stop => ({
  stop_id: "S1",
  code: null,
  name: "Parada Um",
  latitude: -22.9,
  longitude: -43.2,
  parent_station: null,
  wheelchair_boarding: null,
  ...over,
});

export const directLine = (over: Partial<DirectLine> = {}): DirectLine => ({
  route_id: "R711",
  short_name: "711",
  long_name: "Estácio – UERJ",
  color: "FCC417",
  text_color: null,
  direction_id: 0,
  headsign: "UERJ",
  board_stop: stop({ stop_id: "B1", name: "Estácio" }),
  alight_stop: stop({ stop_id: "A1", name: "UERJ Portão" }),
  walk_to_board_m: 120,
  walk_from_alight_m: 1500,
  ride_stops: 8,
  ride_seconds: 600,
  door_to_door_seconds: 900,
  ...over,
});

export const prediction = (over: Partial<ArrivalPrediction> = {}): ArrivalPrediction => ({
  line_short_name: "711",
  vehicle_id: "V1",
  distance_m: 800,
  speed_kmh: 20,
  eta_seconds: 240,
  eta_minutes: 4,
  eta_at: "2026-05-11T10:04:00Z",
  route_long_name: null,
  route_color: null,
  ...over,
});

export const arrival = (over: Partial<ScheduledArrival> = {}): ScheduledArrival => ({
  arrival_seconds: 7 * 3600 + 10 * 60,
  arrival_time: "07:10:00",
  trip_id: "T1",
  headsign: null,
  route_id: "R711",
  route_short_name: "711",
  route_long_name: "Estácio – UERJ",
  route_color: null,
  ...over,
});

export const vehicle = (over: Partial<VehiclePosition> = {}): VehiclePosition => ({
  vehicle_id: "B11622",
  line_id: "485",
  recorded_at: "2026-05-11T10:00:00Z",
  sent_at: "2026-05-11T10:00:01Z",
  received_at: "2026-05-11T10:00:02Z",
  latitude: -22.9,
  longitude: -43.2,
  speed_kmh: 0,
  ...over,
});

export const lineRealtime = (over: Partial<LineRealtime> = {}): LineRealtime => ({
  routes: [
    {
      route_id: "R485",
      agency_id: "A",
      short_name: "485",
      long_name: "Gávea – Centro",
      route_type: 700,
      color: "FCC417",
      text_color: null,
    },
  ],
  vehicles: [],
  ...over,
});

export const alertRule = (over: Partial<AlertRule> = {}): AlertRule => ({
  id: "r1",
  device_id: "dev",
  line_short_name: "711",
  stop_id: "S1",
  threshold_minutes: 5,
  created_at: "2026-05-11T10:00:00Z",
  last_triggered_at: null,
  ...over,
});

export const leg = (over: Partial<TripLeg> = {}): TripLeg => ({
  mode: "BUS",
  start_time: "2026-05-11T10:00:00Z",
  end_time: "2026-05-11T10:20:00Z",
  duration_s: 1200,
  distance_m: 5000,
  from_name: "A",
  from_lat: -22.97,
  from_lon: -43.18,
  to_name: "B",
  to_lat: -22.9,
  to_lon: -43.17,
  route_short_name: "474",
  route_long_name: null,
  headsign: null,
  interline: false,
  geometry: [],
  ...over,
});

export const connection = (over: Partial<Connection> = {}): Connection => ({
  from_route: "474",
  to_route: "SV",
  wait_seconds: 300,
  wait_minutes: 5,
  kind: "OK",
  ...over,
});

export const itinerary = (over: Partial<Itinerary> = {}): Itinerary => ({
  start_time: "2026-05-11T10:00:00Z",
  end_time: "2026-05-11T10:30:00Z",
  duration_s: 1800,
  walk_distance_m: 300,
  transfers: 0,
  legs: [leg()],
  connections: [],
  ...over,
});

export const snapshotLatest = (over: Partial<SnapshotLatest> = {}): SnapshotLatest => ({
  version: "v2",
  generated_at: "2026-05-16T03:00:00Z",
  size_bytes: 1024,
  sha256: "abc",
  route_count: 1,
  stop_count: 1,
  url: "/snapshots/v2/bundle.json.gz",
  ...over,
});

export const bundle = (over: Partial<OfflineBundle> = {}): OfflineBundle => ({
  meta: {
    version: "v2",
    feed_version: "f1",
    generated_at: "2026-05-16T03:00:00Z",
    route_count: 1,
    stop_count: 1,
  },
  routes: [{ route_id: "R485", short_name: "485", long_name: "Gávea – Centro", color: null }],
  stops: [{ stop_id: "S1", name: "Parada Um", code: null, lat: -22.9, lon: -43.2 }],
  line_shapes: {},
  headways: { "485": 600 },
  stop_lines: { S1: ["485"] },
  ...over,
});
