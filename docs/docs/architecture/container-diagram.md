---
sidebar_position: 3
---

# C4 — Containers

The runnable pieces and how they talk, as they run **today** (local-first; see
[ADR-0023](../adrs/0023-local-first-tailscale.md)).

```mermaid
flowchart LR
    rider(["Rider<br/><small>Phone browser on the tailnet</small>"])

    subgraph mac["Developer Mac (MagicDNS name on the tailnet)"]
        direction LR
        ts{{"<b>tailscale serve</b><br/><small>HTTPS, tailnet only<br/>:8443 → :3000 · :10000 → :8002</small>"}}
        web["<b>Web PWA</b><br/><small>Next.js 15, React 19, MapLibre,<br/>TanStack Query, zustand<br/>pnpm dev -H 0.0.0.0 · :3000</small>"]

        subgraph proc["python -m vambora.main (one process)"]
            direction TB
            api["<b>API</b><br/><small>FastAPI / uvicorn · :8002</small>"]
            poller["<b>Vehicle poller</b><br/><small>SppoPoller loop, every 30 s</small>"]
            evaluator["<b>Alert evaluator</b><br/><small>loop, every 30 s</small>"]
        end

        subgraph compose["docker compose (backend/)"]
            direction TB
            db[("<b>PostgreSQL 16</b><br/><small>TimescaleDB + PostGIS<br/>:5432</small>")]
            redis[("<b>Redis 7</b><br/><small>:6379 · provisioned, unused</small>")]
            otp["<b>OpenTripPlanner 2.5</b><br/><small>:8080 · optional</small>"]
        end
        snap[/"Offline bundles<br/><small>backend/snapshots/ (local FS)</small>"/]
    end

    gtfsrt[["SMTR GTFS-RT"]]
    mdb[["Mobility Database GTFS zip"]]
    nominatim[["OSM Nominatim"]]

    rider -- "HTTPS :8443 (pages, JS)<br/>HTTPS :10000 (JSON)" --> ts
    ts -- ":3000" --> web
    ts -- ":8002" --> api
    api -- "GET /search (≤ 1 req/s)<br/>GET /places/search only" --> nominatim
    api -- "SQL (asyncpg)" --> db
    api -- "GraphQL /otp/gtfs/v1<br/>(POST /trips/plan only)" --> otp
    api -- "write / read bundles" --> snap
    poller -- "GET protobuf" --> gtfsrt
    poller -- "upsert positions" --> db
    evaluator -- "rules + ETA query" --> db
    api -- "POST /admin/catalog/import" --> mdb

    classDef ext fill:#666,color:#fff,stroke:#444
    class gtfsrt,mdb,nominatim ext
```

## Containers

| Container | Tech | Responsibility |
|---|---|---|
| Web PWA | Next.js 15 App Router, React 19, MapLibre GL, TanStack Query, zustand, next-intl (pt-BR) | Map, line/stop pages, commute board, planner, alerts, offline mode. The browser calls the API directly (`NEXT_PUBLIC_API_BASE_URL`). |
| API | FastAPI on uvicorn | REST endpoints, OpenAPI schema (source of the web's generated types). |
| Vehicle poller | asyncio task (`adapters/inbound/workers/sppo_poller.py`; name is historical) | Runs `IngestVehiclePositions` every `SPPO_POLL_INTERVAL_SECONDS` (30). |
| Alert evaluator | asyncio task (`adapters/inbound/workers/alert_evaluator.py`) | Runs `EvaluateAlerts` every 30 s; triggers go to the logging notifier. |
| PostgreSQL | `timescale/timescaledb-ha:pg16` | GTFS catalog, `vehicle_positions` hypertable, hourly continuous aggregate, alert rules. |
| Redis | `redis:7-alpine` | Started by compose but **not used**: the event bus is in-process. |
| OpenTripPlanner | `opentripplanner/opentripplanner:2.5.0` | Multi-modal routing for `POST /trips/plan`. Optional and heavy; the commute board does **not** need it ([ADR-0025](../adrs/0025-direct-lines-query.md)). |

API, poller and evaluator share one process and one composition root
(`build_container` in `adapters/inbound/http/dependencies.py`), so they share
the DB pool and HTTP client. They can be split into separate processes later
without touching the application layer.

## Paused: AWS serverless shape

The same application layer also runs as two Lambdas (API function URL +
scheduled poller) against managed Postgres. That deployment is **paused**; see
[ADR-0023](../adrs/0023-local-first-tailscale.md) (its operator runbook is kept
out of the published docs).
