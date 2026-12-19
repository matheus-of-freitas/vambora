---
sidebar_position: 1
---

# Ubiquitous language

Terms used consistently across code, docs, conversations, and PR descriptions. If a name conflicts here, this page wins.

## Transit primitives

- **GTFS** — General Transit Feed Specification. Open standard for static transit data (routes, stops, schedules).
- **GTFS-RT** — GTFS Realtime. Protocol Buffers extension of GTFS. SMTR publishes bus vehicle positions in it; this is Vambora's live feed ([GTFS-Realtime](../data-sources/gtfs-realtime.md)).
- **SPPO** — Sistema de Transporte Público por Ônibus. Rio's bus system; also the name of SMTR's legacy JSON GPS API, shut down in Nov 2026 ([SPPO](../data-sources/sppo.md)). The poller class is still called `SppoPoller`.
- **SMTR** — Secretaria Municipal de Transportes, Rio's transport department and publisher of both feeds.
- **`route_id` vs short name** — GTFS `route_id` (`O0711AAA0A`) identifies a route variant; the **short name** (`711`) is the line number riders know. Tracking and the API key lines by short name.
- **BRT** — Bus Rapid Transit. In Rio: TransOeste, TransCarioca, TransOlimpica, TransBrasil.
- **VLT** — Veículo Leve sobre Trilhos. Modern light rail in downtown Rio.
- **MetroRio** — Rio's subway. Privately operated. No public real-time API. Phase 2 synthetic GTFS only.
- **SuperVia** — Rio's commuter rail. Privately operated. No public real-time API. Phase 2 synthetic GTFS only.
- **OTP** — OpenTripPlanner v2. Open-source multi-modal trip planner.

## Data shapes

- **Hypertable** — TimescaleDB's time-partitioned table abstraction. `vehicle_positions` is one, partitioned by `recorded_at` with 1-day chunks.
- **Continuous aggregate** — TimescaleDB's incrementally maintained materialized view.
- **Bundle** — the offline data package downloaded by clients (GTFS plus precomputed aggregates).
- **Headway** — time between consecutive vehicles on the same line.
- **Dwell time** — time a vehicle spends stopped at a stop.
- **Geofence** — virtual perimeter around a location used to trigger alerts.
- **Direct line** — a line whose single trip serves a stop near the origin and, later in the same trip, a stop near the destination (no transfer). See [Commute board](../features/commute.md).
- **Board / alight stop** — where the rider gets on / off a direct line.
- **Door-to-door time** — walk to the board stop + scheduled ride + walk from the alight stop, excluding the wait.
- **Saved place** — *Casa* or *UERJ*, stored only on the device. Set by tapping the map or by address search.
- **Geocoding** — turning a typed address into coordinates (`Geocoder` port, OSM Nominatim). See [Nominatim](../data-sources/nominatim.md).
- **Ida / Volta** — the two directions of the commute: Casa → UERJ and UERJ → Casa.

## Identity and timing

- **Device ID** — anonymous UUID generated on first app launch. Scopes favorites and alert rules before optional Phase 2 login.
- **`recorded_at`** — GPS fix time on the vehicle (SPPO `datahora`; GTFS-RT `vehicle.timestamp`). Source-of-truth for trajectory math.
- **`sent_at`** — vehicle→server transmission time (SPPO `datahoraenvio`).
- **`received_at`** — server arrival time (SPPO `datahoraservidor`). **Source-of-truth for "is this vehicle live now."** GTFS-RT has one timestamp, so all three are equal for its rows.

## Other

- **FCM** — Firebase Cloud Messaging. Planned push delivery channel (not wired; triggers are logged).
- **Tailnet** — the private Tailscale network the phone and the Mac share; how the app is used today.
