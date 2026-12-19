---
sidebar_position: 2
title: Static GTFS (catalog)
---

# Static GTFS — Mobility Database mirror of SMTR

The catalog (agencies, routes, stops, trips, stop times, shapes, calendars,
frequencies) comes from the **official SMTR GTFS feed**, downloaded through its
**Mobility Database** mirror. Decision: [ADR-0022](../adrs/0022-mobility-database-gtfs.md).

## Source

```
GTFS_URL=https://files.mobilitydatabase.org/mdb-1791/latest.zip
```

- Feed id `mdb-1791` on [mobilitydatabase.org](https://mobilitydatabase.org).
- The current snapshot carries Aug 2026 data with a service calendar running
  into 2027, so arrivals queries work against **today's date**.
- `GTFS_DATE_OVERRIDE` is **no longer needed**. It existed to pin queries to a
  date inside the stale (2023–2025) TUMI feed; leave it unset.

### Previous source (unreachable)

The TUMI data hub mirror (`hub.tumidata.org/.../rdj.zip`) has been unreachable
since mid-2026 and its data stopped in 2025. It remains only as a commented
fallback in `backend/.env.example`.

## Import

```bash
curl -X POST http://localhost:8002/admin/catalog/import
```

`ImportGtfsCatalog` → `GtfsLoader` (download + parse the zip) →
`PostgresCatalogRepository.replace_all` (one transaction, replaces the whole
catalog). Takes a few minutes. Re-run when the feed publishes a new version.
`ENVIRONMENT=local` leaves `/admin/*` open; other environments require the
`X-Admin-Token` header.

Verify:

```bash
curl -s 'http://localhost:8002/lines?limit=5' | jq '.[].short_name'
curl -s 'http://localhost:8002/stops/nearby?lat=-22.9116&lon=-43.2365&radius_m=300' | jq length
```

## What uses it

| Feature | Tables |
|---|---|
| Line search, line pages, route shapes | `gtfs_routes`, `gtfs_trips`, `gtfs_shapes` |
| Nearby stops, stop pages | `gtfs_stops` (PostGIS `geography`) |
| Scheduled arrivals (`/stops/{id}/arrivals`) | `gtfs_stop_times`, `gtfs_calendar`, `gtfs_calendar_dates`, `gtfs_frequencies` |
| Commute board (`/trips/direct`) | `gtfs_stops`, `gtfs_stop_times`, `gtfs_trips`, `gtfs_routes` |
| Live ETAs | route shapes (vehicles are snapped onto them) |
| GTFS-RT route mapping | `gtfs_routes` (`route_id` → `short_name`) |
| Offline bundle | stops, shapes, headways |
| OpenTripPlanner | a copy of the zip in `backend/otp/` (separate graph build) |

## Known quirks

- **No `transfers.txt`.** The planner derives connection slack itself and
  flags tight transfers (`ROUTING_TIGHT_TRANSFER_SECONDS`).
- **Many shape variants per line.** ETAs pick the shape closest to the vehicle.
- **Frequency-based trips.** Some trips are templates expanded through
  `frequencies.txt`; scheduled arrivals expand them.
- OTP needs its own copy of the feed and a graph rebuild when it changes; the
  OTP `build-config.json` service window must contain the dates you query.
