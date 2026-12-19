---
sidebar_position: 1
---

# Architectural overview

Vambora's backend is **Hexagonal (Ports & Adapters)** with three pragmatic
refinements: DDD-lite (bounded contexts, no heavy aggregate modeling),
pragmatic CQRS (commands and queries are separate classes over one database),
and event-ready ingestion (an in-process bus exists; nothing subscribes yet).
Rationale: backend ADR-0001 ([index](../adrs/index.md)). The layer rule is
checked in CI by import-linter ([ADR-0024](../adrs/0024-import-linter-layers.md)).

## Backend layers

Code lives in `backend/src/vambora/`. Arrows point in the direction of imports:
everything depends inward on the domain.

```mermaid
flowchart TB
    subgraph inbound["adapters/inbound (driving)"]
        http["http/routers<br/><small>FastAPI: vehicles, lines, stops,<br/>trips, alerts, snapshots, admin, health</small>"]
        workers["workers<br/><small>SppoPoller, AlertEvaluator</small>"]
        aws["aws<br/><small>Lambda handlers (paused deploy)</small>"]
    end

    subgraph app["application"]
        cmds["commands<br/><small>IngestVehiclePositions, ImportGtfsCatalog,<br/>BuildSnapshot, EvaluateAlerts,<br/>RegisterAlertRule, DeleteAlertRule,<br/>CompactTrackingData</small>"]
        qrys["queries<br/><small>FindDirectLines, GetStopPredictions,<br/>GetStopArrivals, GetLiveVehicles,<br/>GetLineRealtime, PlanTrip, …</small>"]
    end

    subgraph ports["ports/outbound (typing.Protocol)"]
        p1["VehicleTrackingProvider"]
        p2["VehiclePositionRepository<br/>CatalogRepository"]
        p3["PredictionRepository<br/>AlertRuleRepository"]
        p4["GtfsProvider · RoutingEngine"]
        p5["SnapshotStore · Notifier · EventBus"]
    end

    domain["<b>domain</b><br/><small>tracking · catalog · predictions ·<br/>routing · alerts · shared<br/>frozen dataclasses + invariants</small>"]

    subgraph outbound["adapters/outbound (driven)"]
        prov["providers<br/><small>GtfsRtVehicleClient, SppoClient (legacy),<br/>GtfsLoader</small>"]
        pers["persistence<br/><small>Postgres/PostGIS repositories,<br/>Alembic migrations</small>"]
        otp["routing/OtpClient"]
        misc["snapshots/LocalSnapshotStore ·<br/>notifications/LoggingNotifier ·<br/>event_bus/InProcEventBus"]
    end

    root["<b>composition root</b><br/><small>http/dependencies.py build_container</small>"]

    http --> qrys
    http --> cmds
    workers --> cmds
    aws --> cmds
    cmds --> ports
    qrys --> ports
    cmds --> domain
    qrys --> domain
    ports --> domain
    prov -. implements .-> p1
    prov -. implements .-> p4
    pers -. implements .-> p2
    pers -. implements .-> p3
    otp -. implements .-> p4
    misc -. implements .-> p5
    root --> inbound
    root --> outbound
    root --> app
```

| Layer | May import | Contents |
|---|---|---|
| `domain` | stdlib only (no other `vambora` layer, no frameworks) | Value objects and entities with invariants: `VehiclePosition`, `Stop`, `Route`, `DirectLineOption`, `ArrivalPrediction`, `AlertRule`, `Itinerary`, … |
| `ports` | `domain`, `shared` | `typing.Protocol` interfaces for everything outside the process. |
| `application` | `domain`, `ports`, `shared` | One class per use case with an async `__call__`. Depends on ports, never on adapters. |
| `adapters` | everything below + third-party libs | FastAPI, SQLAlchemy/asyncpg, httpx, protobuf, Mangum. Outbound adapters must not import inbound ones. |
| `shared` | — | Config (`Settings`), logging, clock, cross-cutting errors. |

Contracts enforced by `uv run lint-imports` (config in `backend/pyproject.toml`
under `[tool.importlinter]`):

1. **Hexagonal layers**: `main` → `adapters` → `application` → `ports | shared` → `domain`.
2. **Core is framework-free**: `domain`, `application`, `ports` may not import
   FastAPI, Starlette, Pydantic, SQLAlchemy, asyncpg, psycopg, Alembic, httpx,
   protobuf, Mangum, structlog or Redis.
3. **Outbound adapters don't depend on inbound adapters.**
4. **Domain contexts are independent**: `tracking`, `catalog`, `alerts` don't import each other.

`pyproject.toml` is the source of truth if this list drifts.

### Composition root

`build_container(settings)` in `adapters/inbound/http/dependencies.py` is the
only place that knows concrete classes. It builds the DB, the HTTP client, every
adapter, and every use case, and picks the vehicle feed adapter from
`VEHICLE_FEED` (`gtfs_rt` default, `sppo` legacy). `vambora.main` uses the same
container for the API, the poller and the alert evaluator; the Lambda handlers
reuse it too. Tests swap adapters by constructing use cases with fakes.

## Bounded contexts

| Context | Responsibility | State |
|---|---|---|
| `tracking` | Live vehicle positions, ingestion, hourly line stats | Implemented |
| `catalog` | Static GTFS: routes, stops, trips, stop times, shapes, frequencies; direct-line lookup | Implemented |
| `predictions` | Naive ETAs from live GPS projected along route shapes | Implemented |
| `routing` | Multi-modal itineraries via OpenTripPlanner | Implemented (needs OTP running) |
| `alerts` | Device-scoped geofence/ETA rules, server-side evaluation | Implemented (push delivery stubbed) |
| `places` | Address search for saved places (`Geocoder` port → Nominatim) | Implemented |
| `user` | Device identity, favorites | Client-side only (localStorage / IndexedDB) |

## Web layers

`web/src/` has three layers with the same inward rule, checked by
`pnpm lint:boundaries` (`web/scripts/lint-boundaries.sh`, part of `pnpm lint`):

```mermaid
flowchart LR
    appdir["app/<br/><small>thin route files<br/>(page.tsx, layout)</small>"] --> features["features/<br/><small>feature UI + hooks<br/>(commute, lines, stops, …)</small>"]
    features --> shared["shared/<br/><small>api · components · hooks ·<br/>lib · storage · i18n</small>"]
    appdir --> shared
    shared --> schema["shared/api/schema.d.ts<br/><small>generated from backend OpenAPI</small>"]
```

- `shared/api/http.ts` is the one typed client (`openapi-fetch`); payload types come from
  `schema.d.ts`, generated with `pnpm gen:api` from the backend's
  `/openapi.json` and re-exported through `shared/api/openapi.ts`. A backend DTO
  change becomes a TypeScript compile error, not a runtime surprise.
- A feature never imports another feature; `shared/` never imports `app/` or
  `features/`.
- Only `shared/api/` calls the backend (no raw `fetch()` elsewhere).
- Browser persistence lives in `shared/storage/` (favorites, offline bundle) or,
  when feature-private, inside the feature (`features/commute/places.ts`).
- Server state goes through TanStack Query hooks; small client state uses zustand.

See [Conventions](../development/conventions.md) for the rules and
[Data flow](./data-flow.md) for the main request paths.
