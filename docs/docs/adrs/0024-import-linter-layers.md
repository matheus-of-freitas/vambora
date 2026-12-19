---
title: "ADR-0024: Enforce hexagonal layers with import-linter"
---

# ADR-0024: Enforce the hexagonal layer rule with import-linter in CI

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer

## Context

Backend ADR-0001 sets the dependency rule (domain ← application ← adapters,
ports as `typing.Protocol`), but it was enforced only by review. Small leaks
(an application use case importing an adapter type, a framework import in the
domain) are easy to miss and slowly erode testability.

## Decision

Add `import-linter` as a dev dependency and run `uv run lint-imports` in the
backend CI quality job (and locally before pushing). Contracts live in `backend/pyproject.toml`
(`[tool.importlinter]`):

1. **Hexagonal layers** (`layers`): `vambora.main` → `vambora.adapters` →
   `vambora.application` → `vambora.ports | vambora.shared` → `vambora.domain`.
   In words: the domain imports no other `vambora` layer; application imports
   only domain, ports and shared; ports import only domain and shared; adapters
   may import everything below.
2. **Core is framework-free** (`forbidden`): `domain`, `application` and
   `ports` may not import FastAPI, Starlette, Pydantic, SQLAlchemy, asyncpg,
   psycopg, Alembic, httpx, protobuf, Mangum, structlog or Redis.
3. **Outbound adapters don't depend on inbound adapters** (`forbidden`).
4. **Domain contexts are independent** (`independence`): `tracking`,
   `catalog`, `alerts`.

## Consequences

**Positive**

- The architecture is checked, not just described; violations fail CI with the
  exact import chain.
- Keeps the core testable with plain fakes, which supports the coverage goals.

**Negative**

- Some existing shortcuts had to move: use cases that took the pydantic
  `Settings` object now take plain policy values (`application/policies.py`),
  built from `Settings` in the composition root.
- Contracts must be updated when packages are added or renamed.

**Neutral**

- The composition root (`adapters/inbound/http/dependencies.py`) sits in the
  adapters layer and is the one place allowed to know every concrete class.

## Alternatives Considered

- **Review only** — the status quo; proved insufficient.
- **Separate installable packages per layer** — strongest isolation, heavy
  tooling cost for a small codebase.
- **Custom AST test** — reinvents import-linter with worse error messages.
