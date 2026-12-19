---
sidebar_position: 1
title: Local + Tailscale (current)
---

# Runbook: run locally, use it from the phone over Tailscale

This is **how Vambora runs today** ([ADR-0023](../adrs/0023-local-first-tailscale.md)).
Everything runs on one Mac; the phone reaches it through the tailnet.

Placeholders used below: `<mac>.<tailnet>.ts.net` is the Mac's MagicDNS name
(Tailscale app → the Mac → copy the full domain). Never commit real hostnames.

```mermaid
flowchart LR
    phone["Phone browser<br/><small>Tailscale app connected</small>"]
    subgraph mac["Mac on the tailnet"]
        web["next dev · 0.0.0.0:3000"]
        api["vambora.main · 0.0.0.0:8002<br/><small>API + poller + alert evaluator</small>"]
        dc[("docker compose<br/><small>Postgres/Timescale/PostGIS :5432<br/>Redis :6379 · OTP :8080 (optional)</small>")]
    end
    feed[["SMTR GTFS-RT"]]
    ts{{"tailscale serve<br/><small>HTTPS, tailnet only</small>"}}
    phone -- "https://MAC.TAILNET.ts.net:8443" --> ts
    phone -- "API calls https://…:10000" --> ts
    ts -- ":3000" --> web
    ts -- ":8002" --> api
    api --> dc
    api -- "every 30 s" --> feed
```

## One-time setup

1. Install Tailscale on the Mac and the phone, sign in to the same tailnet,
   enable MagicDNS.
2. Backend config, `backend/.env` (from `.env.example`):

   ```bash
   HTTP_PORT=8002          # the web defaults to :8002
   ENVIRONMENT=local       # CORS "*" and /admin open — fine on a private tailnet
   GTFS_URL=https://files.mobilitydatabase.org/mdb-1791/latest.zip
   # VEHICLE_FEED defaults to gtfs_rt; do not set it to sppo (404 since Nov 2026)
   # GTFS_DATE_OVERRIDE must be unset
   ```

3. HTTPS on the tailnet with `tailscale serve` (needs MagicDNS and HTTPS
   certificates enabled in the Tailscale admin console). Browsers often force
   HTTPS (Firefox HTTPS-Only shows `SSL_ERROR_RX_RECORD_TOO_LONG` on a plain-HTTP
   port), and HTTPS also enables the service worker / PWA install. Serve HTTPS
   only allows ports 443, 8443 and 10000; this keeps 443 free for other apps:

   ```bash
   tailscale serve --bg --https=8443  http://localhost:3000   # web
   tailscale serve --bg --https=10000 http://localhost:8002   # API
   tailscale serve status                                       # "(tailnet only)"
   ```

   Both must be HTTPS: an HTTPS page can't call an HTTP API (mixed content).
   Undo with `tailscale serve --https=8443 off` / `--https=10000 off`.

4. Web config, `web/.env.local`:

   ```bash
   NEXT_PUBLIC_API_BASE_URL=https://<mac>.<tailnet>.ts.net:10000
   DEV_ALLOWED_ORIGINS=<mac>.<tailnet>.ts.net
   ```

   `NEXT_PUBLIC_*` is read when `next dev` starts: restart it after changing.

5. Database and catalog:

   ```bash
   cd backend
   docker compose up -d db redis      # add otp only if you need /planner
   uv sync
   uv run alembic upgrade head
   ```

## Start

Two terminals:

```bash
cd backend && uv run python -m vambora.main      # API + poller + alert evaluator
cd web && pnpm dev -H 0.0.0.0                    # web on :3000, all interfaces
```

First run only (backend running), load the static catalog (a few minutes):

```bash
curl -X POST http://localhost:8002/admin/catalog/import
```

On the phone open `https://<mac>.<tailnet>.ts.net:8443/commute`, set *Casa*
by searching the address (or tapping the map), and check the *Ida*/*Volta* tabs.

## Verify

| Check | Command | Expect |
|---|---|---|
| API up | `curl -s localhost:8002/health` | `{"ok":true}` |
| Poller healthy | backend log | `tick.ok fetched=… persisted=…` every 30 s |
| Live buses | `curl -s 'localhost:8002/vehicles?fresh_seconds=120' \| jq length` | hundreds to a few thousand |
| A line is live | `curl -s 'localhost:8002/vehicles?line_id=711' \| jq length` | > 0 during service hours |
| Catalog loaded | `curl -s 'localhost:8002/lines?limit=3' \| jq length` | `3` |
| Commute query | `curl -s 'localhost:8002/trips/direct?from_lat=…&from_lon=…&to_lat=-22.9116&to_lon=-43.2365' \| jq '.[].short_name'` | list of line numbers |
| Reachable over tailnet | from the phone: `https://<mac>.<tailnet>.ts.net:10000/health` | `{"ok":true}` |

## Troubleshoot

| Symptom | Cause | Fix |
|---|---|---|
| Log shows `tick.provider_error ... 404` for `/gps/sppo` | `VEHICLE_FEED=sppo` (or an old `SPPO_URL`-only config); the SPPO API was shut down in Nov 2026 | Remove `VEHICLE_FEED` (default `gtfs_rt`) and restart. See [GTFS-Realtime](../data-sources/gtfs-realtime.md). |
| `tick.provider_error` with a network/timeout error | GTFS-RT feed down or Mac offline | Wait; the poller retries every tick. `curl -I` the feed URL to confirm. |
| `/trips/direct`, `/lines` return `[]`; stop pages empty | Catalog never imported (or import failed) | Run `POST /admin/catalog/import`, watch the backend log, re-check `/lines`. |
| Scheduled times empty but catalog loaded | `GTFS_DATE_OVERRIDE` still set to an old date | Unset it and restart the backend. |
| Vehicles show odd line ids like `O0711AAA0A` | Catalog empty and route id didn't match the fallback regex | Import the catalog; the route map refreshes within an hour (restart to force). |
| `SSL_ERROR_RX_RECORD_TOO_LONG` / "Secure connection failed" | Browser forced HTTPS onto a plain-HTTP port (`:3000`/`:8002`) | Use the `tailscale serve` URLs (`https://…:8443`, API `https://…:10000`). |
| Phone can't open `:8443` at all | Tailscale off on one device; `tailscale serve` not configured; `next dev` not running | Connect both devices; `tailscale serve status`; start `pnpm dev`. Test `tailscale ping <mac>`. |
| Page loads over HTTPS but API calls are blocked (mixed content) | `NEXT_PUBLIC_API_BASE_URL` still `http://…` | Point it at the HTTPS serve port (`https://…:10000`) and restart `pnpm dev`. |
| Page loads on the phone but stays blank / never hydrates, console mentions blocked dev origin | `DEV_ALLOWED_ORIGINS` missing or wrong | Set it to the exact MagicDNS host (no scheme, no port) and restart `pnpm dev`. |
| Page loads but every API call fails; console shows CORS error | Backend `ENVIRONMENT` not `local` and `CORS_ALLOW_ORIGINS` doesn't list `https://<mac>.<tailnet>.ts.net:8443` | Use `ENVIRONMENT=local`, or add the exact origin (scheme + host + port) to `CORS_ALLOW_ORIGINS`. |
| Page loads, API calls go to `localhost:8002` and fail on the phone | `NEXT_PUBLIC_API_BASE_URL` unset or `next dev` not restarted | Set it to the tailnet URL and restart `pnpm dev`. |
| Phone reaches `:8443` but not `:10000` | Only the web is served | `tailscale serve --bg --https=10000 http://localhost:8002`. |
| Live ETAs never show, only "Programado" | No live vehicle on that line near the stop right now, or poller not running | Check `/vehicles?line_id=<line>`; ETAs need a fresh fix (≤ 180 s) on the route shape. |
| PWA "install" missing on the phone | Opened over plain HTTP (not a secure context) | Use the HTTPS serve URL. |

## Stop

`Ctrl-C` both terminals, then `cd backend && docker compose stop`.
`docker compose down -v` also wipes the database (you'll need to re-import the catalog).
