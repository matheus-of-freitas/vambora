---
title: "ADR-0022: Mobility Database mirror for static GTFS"
---

# ADR-0022: Use the Mobility Database mirror of the SMTR static GTFS

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer

## Context

The catalog was imported from the TUMI data hub mirror of Rio's GTFS. That
mirror became unreachable in mid-2026, and its data ended in 2025, which forced
a `GTFS_DATE_OVERRIDE` hack so scheduled-arrival queries hit a date inside the
old calendar. Scheduled times shown for "today" were therefore not today's.

## Decision

Set `GTFS_URL=https://files.mobilitydatabase.org/mdb-1791/latest.zip`, the
Mobility Database mirror (feed `mdb-1791`) of the official SMTR feed. Its
current snapshot has Aug 2026 data with a calendar into 2027. Stop using
`GTFS_DATE_OVERRIDE` (the setting remains, unset). Keep the TUMI URL only as a
commented fallback.

## Consequences

**Positive**

- Scheduled arrivals and the commute board use the real current schedule.
- `latest.zip` is a stable URL that tracks new SMTR versions; re-import picks
  them up.
- GTFS `route_id`s match those in the GTFS-RT feed ([ADR-0021](./0021-gtfs-realtime-feed.md)).

**Negative**

- Still a third-party mirror; if it lags SMTR, so do we.
- `latest.zip` can change shape between imports; the import replaces the whole
  catalog in one transaction, so a bad feed shows up as an import failure, not
  half-loaded data.

**Neutral**

- OpenTripPlanner needs its own copy of the zip and a graph rebuild.

## Alternatives Considered

- **Keep TUMI** — unreachable and stale.
- **Download from SMTR directly** — no stable, documented static-GTFS URL was
  found; revisit if one appears.
- **Pin a dated snapshot** — reproducible, but needs manual bumps to stay current.
