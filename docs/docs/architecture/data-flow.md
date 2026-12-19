---
sidebar_position: 4
---

# Data flow

The three paths that matter: live ingestion, live ETA prediction, and the
commute board.

## 1. Live tracking: ingest → store → predict

```mermaid
sequenceDiagram
    autonumber
    participant Feed as SMTR GTFS-RT feed
    participant Poller as SppoPoller (worker)
    participant Ingest as IngestVehiclePositions
    participant Client as GtfsRtVehicleClient
    participant Repo as PostgresVehiclePositionRepository
    participant DB as Postgres (TimescaleDB + PostGIS)
    participant App as Web PWA
    participant API as FastAPI /stops
    participant Pred as GetStopPredictions

    loop every 30 s
        Poller->>Ingest: __call__()
        Ingest->>Client: fetch(since, until)
        Client->>Feed: GET /gtfs/realtime/onibus/vehicle-positions
        Feed-->>Client: FeedMessage (protobuf, FULL_DATASET)
        Client->>Client: drop fixes older than 5 min, map route_id to short name
        Client-->>Ingest: list of VehiclePosition
        Ingest->>Repo: upsert_many(positions)
        Repo->>DB: INSERT ... ON CONFLICT (vehicle_id, recorded_at) DO NOTHING
        Ingest-->>Poller: IngestResult(fetched, persisted)
    end

    App->>API: GET /stops/{stop_id}/predictions
    API->>Pred: __call__(stop_id)
    Pred->>DB: latest fix per live vehicle (received_at fresh),<br/>snap vehicle + stop onto route shape (ST_LineLocatePoint)
    DB-->>Pred: remaining distance and speed per vehicle
    Pred-->>API: list of ArrivalPrediction (ETA = distance / max(speed, 15 km/h))
    API-->>App: PredictionDTO[]
```

Key points:

- **Route mapping.** GTFS-RT vehicles carry a GTFS `route_id` such as
  `O0711AAA0A`; tracking is keyed by the line short name (`711`). The adapter
  looks it up in the catalog (cached for an hour) and falls back to a regex on
  the SMTR id shape. An empty catalog therefore still yields sensible line ids.
- **Liveness** is judged on `received_at`. GTFS-RT has one timestamp per fix,
  so `recorded_at = sent_at = received_at` for GTFS-RT rows; the three columns
  only differ for legacy SPPO rows ([SPPO](../data-sources/sppo.md)).
- **Dedup.** The feed is a full snapshot every time, so a parked bus repeats
  the same fix. `UNIQUE (vehicle_id, recorded_at)` + `ON CONFLICT DO NOTHING`
  drops the repeats.
- **History.** `vehicle_positions` is a TimescaleDB hypertable with a
  continuous hourly aggregate (`GET /lines/{short_name}/stats`) and a retention
  policy.
- **ETAs are naive**: no trip matching, dwell time or traffic. Tuning lives in
  `ETA_*` settings (fresh window 180 s, fallback 15 km/h, horizon 1 h, snap 150 m).
- `GET /vehicles?line_id=…` and `GET /lines/{short_name}/realtime` read the
  same table (`DISTINCT ON (vehicle_id)`) for the map.

## 2. Commute board request

Full feature description: [Commute board](../features/commute.md).

```mermaid
sequenceDiagram
    autonumber
    actor Rider
    participant Board as /commute page (web)
    participant LS as localStorage
    participant API as FastAPI
    participant Find as FindDirectLines
    participant Cat as PostgresCatalogRepository
    participant DB as Postgres + PostGIS

    Rider->>Board: open /commute
    Board->>LS: loadPlaces() (key vambora:places:v1)
    LS-->>Board: Casa (if set), UERJ (preset or saved)
    Board->>Board: pick tab: Ida before noon BRT, Volta after
    Board->>API: GET /trips/direct?from_lat&from_lon&to_lat&to_lon&radius_m=400
    API->>Find: __call__(origin, destination, radius_m)
    Find->>Cat: direct_line_candidates(...)
    Cat->>DB: ST_DWithin stops near each point,<br/>self-join gtfs_stop_times on trip_id<br/>where board seq < alight seq
    DB-->>Cat: one row per (route, direction, board stop, alight stop)
    Cat-->>Find: list of DirectLineOption
    Find->>Find: best pair per (route, direction) by walk + ride time
    Find-->>API: sorted options (limit 20)
    API-->>Board: DirectLineDTO[] (cached 1 h client-side)

    loop each line card (its board stop)
        par live
            Board->>API: GET /stops/{board_stop}/predictions?limit=20
            API-->>Board: live ETAs
        and scheduled
            Board->>API: GET /stops/{board_stop}/arrivals?limit=30
            API-->>Board: scheduled departures
        end
        Board->>Board: keep this line only, show "Ao vivo" ETAs if any, else "Programado" times
    end
    Board-->>Rider: favorite lines first, then fastest door to door
```

## 3. Static catalog import

```mermaid
sequenceDiagram
    participant Op as Operator (curl)
    participant API as POST /admin/catalog/import
    participant Imp as ImportGtfsCatalog
    participant Loader as GtfsLoader
    participant MDB as Mobility Database
    participant Cat as PostgresCatalogRepository

    Op->>API: POST
    API->>Imp: __call__()
    Imp->>Loader: load()
    Loader->>MDB: GET mdb-1791/latest.zip
    MDB-->>Loader: GTFS zip
    Loader-->>Imp: GtfsBundle (agencies, routes, stops, trips, stop_times, shapes, calendars, frequencies)
    Imp->>Cat: replace_all(bundle) (single transaction)
    API-->>Op: ImportResultDTO (counts)
```

Run it once after the first `alembic upgrade head`, and again when the feed
publishes a new version. `ENVIRONMENT=local` leaves `/admin/*` open; elsewhere
it needs `X-Admin-Token`.
