---
title: "ADR-0023: Local-first hosting over Tailscale"
---

# ADR-0023: Run locally and reach it over Tailscale instead of cloud hosting

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer
- Pauses backend ADR-0006 (AWS serverless deploy); the deployment is not torn
  down in code, only not operated.

## Context

The backend was deployed to AWS Lambda + Supabase (backend ADR-0006) after the
Oracle VM plan stalled. The deployed API started returning 403, and the
serverless shape forced concessions (no OTP, no TimescaleDB, 24 h retention,
one poll per minute). The actual user right now is one person tracking a daily
commute. Spending effort on cloud operations before the product proves useful
is the wrong order.

## Decision

- Run the whole stack on the developer's Mac: `docker compose up -d`
  (Postgres + TimescaleDB + PostGIS, Redis, optional OTP),
  `uv run python -m vambora.main` (API + poller + alert evaluator on
  `0.0.0.0:8002`), `pnpm dev -H 0.0.0.0` (web on `:3000`).
- Use it from a phone over **Tailscale**: open
  `http://<mac>.<tailnet>.ts.net:3000`. The web is pointed at the API with
  `NEXT_PUBLIC_API_BASE_URL=http://<mac>.<tailnet>.ts.net:8002` and allowed to
  serve dev assets to that host with `DEV_ALLOWED_ORIGINS` in `web/.env.local`.
- Mark the AWS runbook as paused; keep the code (`adapters/inbound/aws`,
  `template.yaml`) and the page for a later decision.
- Revisit public hosting only if the app proves useful day to day.

## Consequences

**Positive**

- Full feature set (TimescaleDB, OTP, 30 s polling, long retention) at $0.
- No public attack surface: the tailnet is private and authenticated; `/admin`
  being open in `ENVIRONMENT=local` is acceptable.
- Fast iteration: changes are live on the phone after a reload.

**Negative**

- Works only while the Mac is awake, online and running the stack; live
  history has gaps when it isn't.
- The phone needs the Tailscale app connected.
- Plain HTTP on the tailnet: PWA install and service-worker features that
  require a secure context may not work on the phone (Tailscale is encrypted
  underneath, but the browser doesn't know that).

**Neutral**

- Cloudflare Pages hosting for the web/docs is unaffected but has no backend.

## Alternatives Considered

- **Fix the AWS deploy** — doable later; not needed to learn whether the app is useful.
- **Tailscale Funnel / public tunnel** — exposes the API publicly; not needed for one user.
- **Same Wi-Fi LAN only** — works at home, not on the bus or at the university.
