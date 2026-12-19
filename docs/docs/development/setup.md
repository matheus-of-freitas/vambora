---
sidebar_position: 1
---

# Local setup

You need: Docker, [`uv`](https://github.com/astral-sh/uv), Node 20+,
[`pnpm`](https://pnpm.io/) 10. For phone access, also
[Tailscale](https://tailscale.com) — see the
[Local + Tailscale runbook](../operations/local-tailscale.md).

## Backend

```bash
cd backend
cp .env.example .env                  # then set HTTP_PORT=8002 (the web's default)
docker compose up -d db redis         # Postgres 16 + TimescaleDB + PostGIS, Redis
uv sync
uv run alembic upgrade head
uv run python -m vambora.main         # API + GTFS-RT poller + alert evaluator, one process
```

Load the static catalog once (backend running, takes a few minutes):

```bash
curl -X POST localhost:8002/admin/catalog/import
```

Verify:

```bash
curl -s localhost:8002/health                                  # {"ok":true}
curl -s 'localhost:8002/vehicles?fresh_seconds=120' | jq length   # > 0 after ~30 s
curl -s 'localhost:8002/lines?limit=3' | jq '.[].short_name'
open http://localhost:8002/docs                                # OpenAPI UI
```

Notes:

- `VEHICLE_FEED` defaults to `gtfs_rt`. Don't set it to `sppo` — that API is
  gone ([SPPO (legacy)](../data-sources/sppo.md)).
- Leave `GTFS_DATE_OVERRIDE` unset ([Static GTFS](../data-sources/gtfs-static.md)).
- OpenTripPlanner (`docker compose up -d otp`) is only needed for `/planner`
  (`POST /trips/plan`). Its first graph build needs several GB of RAM; see the
  comments in `backend/docker-compose.yml`.

## Web

```bash
cd web
cp .env.example .env.local             # NEXT_PUBLIC_API_BASE_URL=http://localhost:8002
pnpm install
pnpm dev                               # add -H 0.0.0.0 to reach it from other devices
```

Open [http://localhost:3000](http://localhost:3000) for the live map, and
`/commute` for the [commute board](../features/commute.md). Other pages:
`/lines/<short_name>`, `/stops/<stop_id>`, `/planner`, `/favorites`,
`/offline`, `/design` (component kitchen sink).

After changing a backend DTO, regenerate the web's API types with the backend
running:

```bash
cd web && pnpm gen:api && pnpm typecheck
```

## Docs

```bash
cd docs
pnpm install
pnpm start          # dev server with hot reload
pnpm build          # fails on broken links and invalid Mermaid
```

## Quality gates

Run locally the same commands CI runs:

| Gate | Backend (`backend/`) | Web (`web/`) |
|---|---|---|
| Format + lint | `uv run ruff format --check` · `uv run ruff check src tests` | `pnpm lint` (Biome + `lint:design` + `lint:boundaries`) |
| Types | `uv run mypy src tests` (strict) | `pnpm typecheck` (`tsc --noEmit`, strict) |
| Architecture | `uv run lint-imports` | — |
| Unit tests | `uv run pytest -m unit` | `pnpm test` (Vitest) |
| Integration | `uv run pytest -m integration` (Docker; testcontainers) | — |
| Coverage | `uv run pytest --cov=src --cov-report=term-missing --cov-fail-under=95` | `pnpm test:coverage` (Vitest, v8) |
| E2E | — | `pnpm e2e` (Playwright; backend must be running) |
| Docs | — | `cd docs && pnpm build` |

Details and thresholds: [Conventions → Testing](./conventions.md#testing-strategy).

## Tearing down

```bash
cd backend && docker compose down      # keep data
cd backend && docker compose down -v   # -v wipes the database volume (re-import the catalog after)
```
