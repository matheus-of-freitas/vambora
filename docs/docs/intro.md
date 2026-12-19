---
slug: /
title: Introduction
sidebar_position: 1
---

# Vambora

> Real-time tracking, multi-modal routing, and proximity alerts for Rio de Janeiro public transit. Open-source, near-zero hosting cost.

## Current state (Dec 2026)

- **Runs locally** on one Mac (Docker Compose + `uv` + `pnpm dev`) and is used
  from a phone over Tailscale — [runbook](./development/local-tailscale.md).
- **Live buses** from SMTR's GTFS-Realtime feed; **catalog** from the
  Mobility Database mirror of SMTR's static GTFS.
- **Headline feature:** the [commute board](./features/commute.md) — Casa ↔ UERJ,
  direct lines with live or scheduled next buses.
- Also: live map, line and stop pages, naive ETAs, trip planner (needs
  OpenTripPlanner), stop alerts (push stubbed), offline bundle, installable PWA.

## What lives in this site

- **Architecture** — the system's structure, sequence diagrams, and design rationale.
- **Features** — how user-facing features work end to end.
- **ADRs** — every non-trivial decision recorded with context and alternatives.
- **Domain** — the ubiquitous language and the bounded contexts of the model.
- **Data sources** — every external feed we depend on, with quirks and integration notes.
- **Development** — how to run the stack locally and what conventions apply.
- **Operations** — the current local + Tailscale runbook, plus paused/retired hosting notes.

## Layout

A single monorepo (`vambora`):

| Path | Purpose |
|---|---|
| `backend/` | API + ingestion/alert workers (Python 3.12, FastAPI, hexagonal; TimescaleDB + PostGIS) |
| `web/` | Next.js 15 PWA (React 19, MapLibre, TanStack Query, zustand) |
| `docs/` | This site (Docusaurus 3) |

A native Android app (Kotlin + Compose) is planned. This site is the
navigable documentation for the architecture and decisions.

## Goals

- Real-time tracking of buses, BRT, and VLT in Rio.
- Multi-modal route planning with transfers.
- Configurable proximity push notifications.
- Robust offline mode (downloaded GTFS bundle).
- Web + Android, sharing one backend.
- Hexagonal architecture extensible to other cities.
- Strong typing, high test coverage, excellent documentation.
- Open-source, MIT-licensed, ~$0/month hosting.
