---
sidebar_position: 1
title: Index
---

# Architecture Decision Records

Decisions are recorded close to the code they affect. Backend-internal ADRs
0001–0006 live in `backend/docs/adrs/`; cross-cutting ADRs from 0021 on live on
this site.

## Backend ADRs (`backend/docs/adrs/`)

| # | Status | Title |
|---|---|---|
| 0001 | Accepted | Hexagonal architecture with DDD-lite, pragmatic CQRS, event-driven ingestion |
| 0002 | Accepted | Python 3.12 + FastAPI for the backend |
| 0003 | Accepted | PostgreSQL 16 + TimescaleDB + PostGIS as the single store |
| 0004 | Accepted | Redis for cache and pub/sub |
| 0005 | Accepted | OpenTripPlanner v2 for multi-modal routing |
| 0006 | Accepted, **paused** by [ADR-0023](./0023-local-first-tailscale.md) | AWS serverless deployment (Lambda + managed Postgres) |

## Project ADRs (this site)

| # | Status | Title |
|---|---|---|
| [0021](./0021-gtfs-realtime-feed.md) | Accepted | Switch the live vehicle feed from SPPO JSON to SMTR GTFS-Realtime |
| [0022](./0022-mobility-database-gtfs.md) | Accepted | Use the Mobility Database mirror of the SMTR static GTFS |
| [0023](./0023-local-first-tailscale.md) | Accepted | Run locally and reach it over Tailscale instead of cloud hosting |
| [0024](./0024-import-linter-layers.md) | Accepted | Enforce the hexagonal layer rule with import-linter in CI |
| [0025](./0025-direct-lines-query.md) | Accepted | A GTFS direct-lines query, not OpenTripPlanner, for the commute board |
| [0026](./0026-address-search-nominatim.md) | Accepted | Address search through a backend geocoder port (OSM Nominatim) |

### Numbering

`plan.md` reserves 0006–0020 for its initial ADR list (MapLibre, Next.js,
Android, FCM, Oracle/Coolify as ADR-0011, …). Only 0001–0005 of that list were
written, and backend ADR-0006 reused a reserved number. To avoid more
collisions (backend ADR-0006 already refers to the planned ADR-0011), new ADRs
start at **0021** and count up. Write a reserved-number ADR only for the topic
`plan.md` assigns it.

## Format

Every ADR uses the template from `plan.md` §"Architecture Decision Records (ADRs)":

```markdown
# ADR-NNNN: <Title>
- Status: Proposed | Accepted | Superseded by ADR-XXXX | Deprecated
- Date: YYYY-MM-DD
- Deciders: @username

## Context
## Decision
## Consequences (Positive / Negative / Neutral)
## Alternatives Considered
```

## When to write a new one

Write an ADR when picking among materially different libraries, languages,
services, or patterns; when reversing a prior decision; or when introducing a
constraint future contributors will silently bump into. Don't write one for
trivial dependency bumps or anything `plan.md` already settles.
