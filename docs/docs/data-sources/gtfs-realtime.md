---
sidebar_position: 1
title: GTFS-Realtime (live buses)
---

# SMTR GTFS-Realtime — vehicle positions

The **current** live feed for Rio's municipal buses, published by SMTR
(Secretaria Municipal de Transportes). It replaced the SPPO JSON API, which was
deprecated in Oct 2026 and shut down in Nov 2026 ([SPPO (legacy)](./sppo.md)).
Decision: [ADR-0021](../adrs/0021-gtfs-realtime-feed.md).

## Endpoint

```
GET https://dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions
```

- No authentication, no query parameters.
- Body: GTFS-Realtime 2.0 `FeedMessage` (Protocol Buffers), `incrementality = FULL_DATASET`.
- Each fetch is the **latest fix per vehicle**, not a time window.

Configured by `GTFS_RT_VEHICLES_URL` (default above) and selected with
`VEHICLE_FEED=gtfs_rt` (the default).

## Fields used

| GTFS-RT field | Vambora field | Notes |
|---|---|---|
| `vehicle.vehicle.id` (fallback `entity.id`) | `vehicle_id` | |
| `vehicle.trip.route_id` | `line_id` (via mapping) | e.g. `O0711AAA0A` → `711` |
| `vehicle.position.latitude/longitude` | `coordinate` | Floats; out-of-range rows are dropped by domain invariants |
| `vehicle.position.speed` | `speed_kmh` | **m/s** in the feed; multiplied by 3.6, negatives clamped to 0 |
| `vehicle.timestamp` | `recorded_at`, `sent_at`, `received_at` | One timestamp per fix fills all three |
| `trip_id`, `direction_id`, `bearing` | `raw` JSONB | Kept only when `STORE_RAW_PAYLOAD=true` |

## Route id → line short name

Tracking, the map and ETAs key vehicles by the line **short name** (`711`),
but the feed carries the GTFS `route_id`.

1. The adapter asks the catalog for `{route_id: short_name}` (all routes),
   caching it for one hour.
2. If the catalog lacks the id (or the lookup fails), a regex fallback parses
   the SMTR id shape: `^O0*([0-9A-Z]+?)[A-Z]{3}[0-9][A-Z]$` —
   `O0711AAA0A` → `711`, `O0813AAN0A` → `813`.
3. Otherwise the raw `route_id` is used as is.

So ingestion works even before the first catalog import, but line ids are only
guaranteed to match catalog short names after it.

## Quirks and rules

- **Staleness.** Fixes older than 5 minutes (relative to the poll time) are
  dropped. Liveness for the map and ETAs is still gated on `received_at`.
- **Repeats.** A parked bus repeats its last fix across polls; the
  `(vehicle_id, recorded_at)` unique key + `ON CONFLICT DO NOTHING` absorbs them.
- **Malformed entities** (no route, no id, no position, no timestamp, invariant
  failure) are skipped and counted in the `gtfs_rt.parse.dropped` log line;
  they never fail a poll.
- **Invalid protobuf** or HTTP errors raise `ProviderError`; the poller logs
  `tick.provider_error` and tries again on the next tick.

## Adapter

`backend/src/vambora/adapters/outbound/providers/gtfs_rt_client.py`
(`GtfsRtVehicleClient`, `parse_feed`, `short_name_from_route_id`). It implements
the `VehicleTrackingProvider` port; the `since` argument is ignored because the
feed is a full snapshot.

Quick check from a shell:

```bash
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' \
  https://dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions
```
