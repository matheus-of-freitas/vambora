"""GET /places/search through the real FastAPI app with a stub container:
DTO mapping, query validation, and ProviderError -> 503. No network."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import cast

import pytest
from fastapi.testclient import TestClient

from vambora.adapters.inbound.http.app import create_app
from vambora.adapters.inbound.http.dependencies import Container
from vambora.application.queries.search_places import SearchPlaces
from vambora.domain.places import GeocodedPlace, MapBounds
from vambora.domain.shared.types import Coordinate
from vambora.shared.config import Settings
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

HADDOCK = GeocodedPlace(
    label="Rua Haddock Lobo, 10",
    detail="Estácio · Rio de Janeiro",
    coordinate=Coordinate(latitude=-22.9133, longitude=-43.2050),
)


@dataclass
class _Geocoder:
    results: list[GeocodedPlace] = field(default_factory=list)
    fail: bool = False
    queries: list[str] = field(default_factory=list)

    async def search(self, query: str, *, within: MapBounds, limit: int) -> list[GeocodedPlace]:
        self.queries.append(query)
        if self.fail:
            raise ProviderError("geocoder failed: 429")
        return self.results


class _StubDB:
    async def dispose(self) -> None: ...


class _StubHttp:
    async def aclose(self) -> None: ...


class _StubContainer:
    def __init__(self, settings: Settings, geocoder: _Geocoder) -> None:
        self.settings = settings
        self.db = _StubDB()
        self.http_client = _StubHttp()
        self.search_places = SearchPlaces(geocoder=geocoder)


def _client(geocoder: _Geocoder) -> TestClient:
    settings = Settings.model_construct(cors_allow_origins="", environment="local")
    stub = cast(Container, _StubContainer(settings, geocoder))
    return TestClient(create_app(settings, container=stub))


def test_search_returns_places() -> None:
    geocoder = _Geocoder([HADDOCK])
    with _client(geocoder) as client:
        resp = client.get("/places/search", params={"q": "haddock lobo 10", "limit": 3})
    assert resp.status_code == 200
    assert resp.json() == [
        {
            "label": "Rua Haddock Lobo, 10",
            "detail": "Estácio · Rio de Janeiro",
            "latitude": -22.9133,
            "longitude": -43.2050,
        }
    ]
    assert geocoder.queries == ["haddock lobo 10"]


def test_short_query_is_empty_without_calling_the_geocoder() -> None:
    geocoder = _Geocoder([HADDOCK])
    with _client(geocoder) as client:
        resp = client.get("/places/search", params={"q": "ab"})
    assert resp.json() == []
    assert geocoder.queries == []


@pytest.mark.parametrize("params", [{}, {"q": ""}, {"q": "x" * 201}, {"q": "rua", "limit": 11}])
def test_invalid_queries_are_422(params: dict[str, str | int]) -> None:
    with _client(_Geocoder()) as client:
        assert client.get("/places/search", params=params).status_code == 422


def test_geocoder_failure_is_503() -> None:
    with _client(_Geocoder(fail=True)) as client:
        resp = client.get("/places/search", params={"q": "rua haddock lobo"})
    assert resp.status_code == 503
    assert resp.json()["detail"].startswith("upstream unavailable")
