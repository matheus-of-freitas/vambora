---
sidebar_position: 2
---

# Tracking context

The `tracking` bounded context owns "where are the vehicles right now."

## Aggregate

- **`VehiclePosition`** — a single GPS observation. Immutable. Validated at construction (lat/lon range, timezone-aware timestamps, non-negative speed).

The implementation is in `backend/src/vambora/domain/tracking/vehicle_position.py`. Hourly per-line aggregates are `HourlyLineStat` (`line_stats.py`).

## Ports

- **`VehicleTrackingProvider.fetch(since, until)`** — returns current positions. Implemented by `GtfsRtVehicleClient` (default; full snapshot, `since` ignored, fixes older than 5 min dropped) and the legacy `SppoClient` (window on server-arrival time). Chosen by `VEHICLE_FEED` in the composition root.
- **`VehiclePositionRepository`** — persistence with three operations:
  - `upsert_many(positions)` — bulk insert with dedup on `(vehicle_id, recorded_at)`.
  - `latest_per_vehicle(line_id?, fresh_seconds, limit)` — current state for the map.
  - `history_for(vehicle_id, limit)` — recent trajectory for one vehicle.
  - `hourly_stats_for_line`, `refresh_hourly_rollup`, `purge_raw_before` — hourly stats and retention (the last two only matter without TimescaleDB).

## Use cases

- **`IngestVehiclePositions`** (command) — fetch a window from the provider, persist via the repository, return a count summary.
- **`GetLiveVehicles`** (query) — DISTINCT ON per vehicle within a freshness window, optionally filtered by line.
- **`GetVehicleHistory`** (query) — trajectory for one vehicle.
- **`GetLineRealtime`**, **`GetLineStats`** (queries) — live vehicles for a line by short name; hourly stats.
- **`CompactTrackingData`** (command) — rollup + purge on plain Postgres (paused serverless deploy).

## What's deliberately not here

- No notion of "trip" (that's `catalog`).
- No ETA computation (that's `predictions`).
- No event publishing. An in-process `EventBus` is wired but has no subscribers; the alert evaluator polls on its own 30 s loop instead.
