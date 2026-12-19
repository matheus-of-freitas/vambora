---
sidebar_position: 2
---

# Conventions

Hard rules. The CI gates enforce most of them; the rest are review discipline.

## All repos

- **Conventional Commits**: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`.
- **One task per branch**, one PR.
- **Squash and merge**.
- **Update relevant ADRs and docs in the same PR** as the code change.
- **No silent design decisions**: write or update an ADR and reference it from the PR description.

## Backend (Python)

- **Hexagonal discipline** ([overview](../architecture/overview.md), [ADR-0024](../adrs/0024-import-linter-layers.md)):
  - `domain/` imports only the standard library (frozen dataclasses + invariants). No Pydantic, SQLAlchemy, FastAPI or HTTP clients.
  - `ports/` are `typing.Protocol`s over domain types; they import only `domain` and `shared`.
  - `application/` (one class per command/query, async `__call__`) imports only `domain`, `ports` and `shared`, and stays framework-free: configuration arrives as plain policy values (`application/policies.py`), not the pydantic `Settings`.
  - `adapters/` implement ports and may use third-party libraries. Outbound adapters never import inbound ones.
  - Only the composition root (`adapters/inbound/http/dependencies.py`, `build_container`) wires concrete classes.
  - Enforced by `uv run lint-imports` (contracts in `pyproject.toml`).
- **Strict typing**: `mypy --strict` over **`src` and `tests`**, with the Pydantic plugin. No `Any` and no `# type: ignore` without a specific error code and a reason.
- **Async by default** for I/O. Sync only when explicitly justified.
- **Errors**: domain invariants raise `InvariantViolation`; upstream failures raise `ProviderError`; each context has its own error base.
- **Logging**: `structlog` with event names (`tick.ok`, `gtfs_rt.parse.dropped`) and key-value pairs. Never log secrets or users' saved places.

## Web (TypeScript)

- **TypeScript strict** is non-negotiable: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`. No `any`, no `@ts-ignore` without a comment; parse `unknown` (e.g. `localStorage`, `JSON.parse`) with type guards.
- **API payload types are generated, not hand-written.** CI (`api-contract` workflow) exports the backend OpenAPI without a server and fails if `schema.d.ts` is stale. Run `pnpm gen:api` (point `NEXT_PUBLIC_API_BASE_URL` at the backend; defaults to `http://localhost:8002`) to regenerate `src/shared/api/schema.d.ts` from the live OpenAPI schema. DTO types are re-exported from it via `src/shared/api/openapi.ts` (e.g. `export type Stop = Schemas["StopDTO"]`); never hand-declare a type that mirrors a backend DTO. Every backend call goes through the one typed client in `src/shared/api/http.ts` (`openapi-fetch` over the generated `paths`), so paths, params, bodies and responses are all compile-time checked; non-2xx responses become `ApiError`. Per-endpoint modules in `shared/api/` add offline fallbacks and error mapping on top. After a backend DTO change: regenerate, then `pnpm typecheck` — a mismatch is now a compile error, not a runtime surprise. `schema.d.ts` is committed (so typecheck/CI need no running backend) and Biome-ignored.
- **Server vs client components**: prefer server components; mark `"use client"` only when needed.
- **Layers**: `app/` holds thin route files (`page.tsx` renders one feature component); `features/<name>/` holds feature UI, hooks and pure logic; `shared/` holds `api/`, `components/`, `hooks/`, `lib/`, `storage/`, `i18n/`. Imports point `app → features → shared`; features don't import each other; only `shared/api` calls the backend. Enforced by `pnpm lint:boundaries`.
- **Storage on device only**: favorites and the offline bundle (`shared/storage/`) and saved places (`features/commute/places.ts`) use localStorage / IndexedDB. They are never sent to the server except as query parameters.
- **Map components live under `src/shared/components/map/`** as MapLibre wrappers; no direct MapLibre calls in feature code.
- **i18n**: every user-facing string comes from `messages/pt-BR.json` via `next-intl`. No hardcoded Portuguese in JSX.

## Testing strategy

| Level | Where | Runs against | Marker / command |
|---|---|---|---|
| Backend unit | `backend/tests/unit/{domain,application,adapters}` | Pure code; use cases with in-memory fakes of the ports; adapters' parsers with fixture payloads; HTTP routers with `httpx`/`respx` mocks | `uv run pytest -m unit` |
| Backend integration | `backend/tests/integration` | **Real** Postgres 16 + TimescaleDB + PostGIS started by **testcontainers** (Docker required): repositories, SQL (`direct_line_candidates`, ETA query), Alembic round trip, plain-Postgres migrations | `uv run pytest -m integration` |
| Web unit | `web/tests/unit` | Vitest + happy-dom: pure helpers, storage, typed API client with mocked `fetch` | `pnpm test` |
| Web e2e | `web/tests/e2e` | Playwright against `next dev` **and a running backend** with an imported catalog | `pnpm e2e` |

Rules:

- Every new use case gets unit tests with fakes; every new SQL query gets an
  integration test. Don't mock the database to test SQL.
- Every test is marked (`unit` / `integration` / `e2e`) so CI can split jobs.
- Fixtures over live network: tests never call SMTR or the Mobility Database.

### Coverage gates

- Backend CI: `pytest --cov=src --cov-fail-under=95` (line + branch, unit +
  integration together; currently ~98 %). Only Protocol stub bodies,
  `TYPE_CHECKING` blocks and `__main__` guards are excluded. Never lower it.
- Web: `pnpm test:coverage` (Vitest, v8 provider) over `src/**`, excluding
  thin route files, MapLibre components and vendored shadcn primitives, which
  Playwright covers instead. Thresholds in `vitest.config.ts`: 95 % statements,
  branches and lines, 100 % functions (currently ~99.8 %).
- Coverage is a floor, not a goal: test behaviour (ranking, invariants, edge
  cases), not lines.

### Type checking

- Backend: `uv run mypy src tests` — strict mode, tests included, so fakes must
  satisfy the port `Protocol`s structurally.
- Web: `pnpm typecheck` — `tsc --noEmit` with `strict` and
  `noUncheckedIndexedAccess`; API types generated by `pnpm gen:api`.
- Docs: `pnpm typecheck` in `docs/`.

## Design system (web)

The design system is a closed inventory documented at [Design / Components](../design/components.md). Tokens (colors, spacing, radius, typography) live as CSS variables in `web/src/app/globals.css` and are documented at [Design / Tokens](../design/tokens.md).

Hard rules, enforced in CI by `pnpm lint:design`:

- **No raw colors in feature code**: no hex literals, no `rgb()/hsl()` strings, no `bg-[#…]` or `text-[#…]` arbitrary Tailwind classes. Use a token. If the token doesn't exist, define it in `globals.css` first.
- **No arbitrary Tailwind values for spacing/sizing**: no `p-[13px]`, `text-[15px]`, `gap-[7px]`. Use the Tailwind scale or the `<Stack>`/`<Heading>`/`<Text>` primitives.
- **No raw `flex`/`grid` containers in feature code**: use `<Stack>`. If the layout shape isn't there, add a `<Stack>` variant.
- **No raw `<h1..h6>`/`<p>` typography in feature code**: use `<Heading>` and `<Text>`.
- **The component inventory is closed**: adding a new component requires updating `docs/design/components.md` and the kitchen sink at `web/src/app/design/page.tsx` in the same PR.
- **One color mode for MVP**: dark only. Light theme arrives in Phase 2.

PRs touching the design system include before/after screenshots from `/design`.

The shadcn-vendored components in `web/src/shared/components/ui/` are exempt from these grep rules — we own them but they ship with their own internal styling.

## Forbidden

- Scraping Moovit, Waze, Google Maps, Cittamobi, or any commercial transit app.
- Storing personal data on the server (favorites stay on device until Phase 2 optional login).
- Committing secrets (`.env.example` documents required vars; real values go in CI secrets and server env).
- iOS code, React Native, or Android Auto support without explicit re-decision.

## Documentation

- **Update docs in the same PR** as code changes.
- **Diagrams as code**: Mermaid only, no binary images for architecture.
- Every REST endpoint has at least one request/response example in the OpenAPI spec.
