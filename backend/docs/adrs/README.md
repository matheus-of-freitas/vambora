# Architecture Decision Records

Each non-trivial architecture choice for `vambora-backend` lives here as a numbered Markdown file. Format follows `plan.md` §"Architecture Decision Records (ADRs)".

| # | Status | Title |
|---|---|---|
| [0001](0001-hexagonal-architecture.md) | Accepted | Hexagonal architecture with DDD-lite, pragmatic CQRS, event-driven ingestion |
| [0002](0002-python-fastapi.md) | Accepted | Python 3.12 + FastAPI for the backend |
| [0003](0003-postgres-timescaledb-postgis.md) | Accepted | PostgreSQL 16 + TimescaleDB + PostGIS as the single store |
| [0004](0004-redis-cache-pubsub.md) | Accepted | Redis for cache and pub/sub |
| [0005](0005-opentripplanner-routing.md) | Accepted | OpenTripPlanner v2 for multi-modal routing |
| [0006](0006-aws-serverless-deploy.md) | Paused (see 0023) | AWS serverless deployment (Lambda + managed Postgres); supersedes ADR-0011 hosting |

Newer decisions (numbered from 0021 because `plan.md` reserves 0006–0020) live in the docs site, under `docs/docs/adrs/`:

| # | Title |
|---|---|
| [0021](../../../docs/docs/adrs/0021-gtfs-realtime-feed.md) | Live positions from SMTR GTFS-Realtime (SPPO API shut down) |
| [0022](../../../docs/docs/adrs/0022-mobility-database-gtfs.md) | Static GTFS from the Mobility Database mirror |
| [0023](../../../docs/docs/adrs/0023-local-first-tailscale.md) | Local-first hosting, phone access over Tailscale (pauses 0006) |
| [0024](../../../docs/docs/adrs/0024-import-linter-layers.md) | Enforce hexagonal layers with import-linter |
| [0025](../../../docs/docs/adrs/0025-direct-lines-query.md) | Direct-lines query instead of OTP for the commute board |
| [0026](../../../docs/docs/adrs/0026-address-search-nominatim.md) | Address search via a geocoder port (OSM Nominatim) |

## When to write a new ADR

Write one when:

- Choosing among materially different libraries, languages, services, or patterns.
- Reversing or superseding a prior decision.
- Introducing a constraint that future contributors will silently bump into (timezone, retention, dedup strategy, etc.).

Don't write one for trivial dependency bumps, formatting choices, or anything already settled in `plan.md`.
