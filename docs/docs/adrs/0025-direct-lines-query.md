---
title: "ADR-0025: Direct-lines query for the commute board"
---

# ADR-0025: A GTFS direct-lines query, not OpenTripPlanner, for the commute board

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer

## Context

The commute board answers one narrow question repeatedly: *which buses take me
from Casa to UERJ (and back), and when is the next one?* OpenTripPlanner can
answer it, but it is heavy (multi-GB graph build, a JVM container, its
`build-config.json` service window must match the query dates) and was already
unavailable in the serverless deployment. The rider's real trips are mostly
single-bus rides.

## Decision

Add `GET /trips/direct` backed by `FindDirectLines`:

- PostGIS `ST_DWithin` finds stops within `radius_m` (default 400 m) of each place.
- A self-join of `gtfs_stop_times` on `trip_id` with
  `board.stop_sequence < alight.stop_sequence` finds trips serving both, in order.
- Keep the best pair per `(route_id, direction_id)` by walk time (1.2 m/s) plus
  scheduled ride time; ranking lives in the application layer.
- The web pairs each option with live ETAs at the board stop, falling back to
  scheduled departures.

Details: [Commute board](../features/commute.md).

## Consequences

**Positive**

- Works with only Postgres + the static catalog; fast (index-backed spatial
  filter + one join), cacheable for hours client-side.
- Easy to reason about and test (unit tests for ranking, integration test for SQL).
- The commute board works even when OTP is not running.

**Negative**

- No transfers, straight-line walking distance, scheduled (not live) ride
  times, waiting time not part of the ranking.
- Duplicates a small slice of what a trip planner does.

**Neutral**

- `/planner` (OTP) remains for multi-leg trips.

## Alternatives Considered

- **OTP for every board refresh** — correct and general, but heavy and
  operationally fragile for a single-user local setup.
- **Hard-code lines 711/239** — zero infrastructure, but wrong as soon as the
  places change and blind to other options.
- **RAPTOR in-process** — supports transfers; too much for the first version.
