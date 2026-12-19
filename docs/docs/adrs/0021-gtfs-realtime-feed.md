---
title: "ADR-0021: GTFS-Realtime as the live vehicle feed"
---

# ADR-0021: Switch the live vehicle feed from SPPO JSON to SMTR GTFS-Realtime

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer

## Context

Live tracking polled the SPPO JSON API (`dados.mobilidade.rio/gps/sppo`) with a
date-range window. SMTR deprecated it in Oct 2026 and shut it down in Nov 2026;
it now returns 404, so the map, ETAs and alerts had no live data. SMTR's
replacement is a keyless GTFS-Realtime 2.0 vehicle-positions feed
(`dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions`, protobuf,
`FULL_DATASET`).

## Decision

- Add `GtfsRtVehicleClient` (`adapters/outbound/providers/gtfs_rt_client.py`)
  implementing the existing `VehicleTrackingProvider` port, parsing with
  `gtfs-realtime-bindings`.
- Make it the default (`VEHICLE_FEED=gtfs_rt`); keep `SppoClient` behind
  `VEHICLE_FEED=sppo`. The choice is made in the composition root.
- Map GTFS `route_id` (e.g. `O0711AAA0A`) to the line short name (`711`) through
  a catalog lookup cached for an hour, with a regex fallback on the SMTR id
  shape, so the rest of the system keeps keying by short name.
- Drop fixes older than 5 minutes; write the single feed timestamp into
  `recorded_at`, `sent_at` and `received_at`.
- Keep the poller (`SppoPoller`, name historical) and the 30 s cadence.

## Consequences

**Positive**

- Live data works again with zero changes to the domain, application layer,
  database schema or web app: the port did its job.
- Standard format; adapters for other cities' GTFS-RT feeds become trivial.
- No window/clock-skew handling: each fetch is a full snapshot.

**Negative**

- The adapter depends on the catalog for line names; before the first import
  it relies on the regex heuristic.
- The three-timestamp model degenerates to one timestamp for new rows.
- Speed is in m/s and must be converted; protobuf adds a dependency.

**Neutral**

- `SPPO_*` setting names stay for the poll interval/window for compatibility.

## Alternatives Considered

- **Keep SPPO** — impossible, the endpoint is gone.
- **Scrape a commercial app** — forbidden by project conventions.
- **Key tracking by GTFS `route_id`** — a cleaner model, but a much larger
  change (schema, API, web, offline bundle) for no user-visible gain now.
