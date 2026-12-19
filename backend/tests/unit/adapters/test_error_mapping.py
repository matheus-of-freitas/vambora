"""Upstream failures surface as 503, not 500."""

from __future__ import annotations

from datetime import datetime
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from vambora.adapters.inbound.http.app import create_app
from vambora.adapters.inbound.http.dependencies import Container
from vambora.shared.config import Settings
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit


class _Closeable:
    async def aclose(self) -> None: ...

    async def dispose(self) -> None: ...


class _FailingPlanner:
    async def __call__(self, **_: Any) -> list[Any]:
        raise ProviderError("otp plan failed: connection refused")


class _StubContainer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.db = _Closeable()
        self.http_client = _Closeable()
        self.plan_trip = _FailingPlanner()


def test_provider_error_maps_to_503() -> None:
    settings = Settings.model_construct(
        cors_allow_origins="", environment="local", routing_enabled=True
    )
    app = create_app(settings, container=cast(Container, _StubContainer(settings)))
    with TestClient(app) as client:
        resp = client.post(
            "/trips/plan",
            json={
                "origin": {"lat": -22.9, "lon": -43.2},
                "destination": {"lat": -22.8, "lon": -43.1},
                "depart_at": datetime(2026, 12, 19, 8).isoformat(),
            },
        )
    assert resp.status_code == 503
    assert "upstream unavailable" in resp.json()["detail"]
