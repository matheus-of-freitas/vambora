"""NominatimGeocoder: request shape, usage-policy guarantees (rate limit,
cache, User-Agent), parsing and error mapping. No network: httpx.MockTransport."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from vambora.adapters.outbound.geocoding.nominatim import NominatimGeocoder, parse_results
from vambora.domain.places import MapBounds
from vambora.domain.places.place import RIO_DE_JANEIRO
from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate
from vambora.ports.outbound.geocoder import Geocoder
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

UERJ_ROW: dict[str, Any] = {
    "lat": "-22.9111653",
    "lon": "-43.2357832",
    "name": "Universidade do Estado do Rio de Janeiro - Campus Maracanã",
    "display_name": "Universidade do Estado do Rio de Janeiro - Campus Maracanã, 524, ...",
    "address": {
        "house_number": "524",
        "road": "Rua São Francisco Xavier",
        "suburb": "Maracanã",
        "city": "Rio de Janeiro",
    },
}
STREET_ROW: dict[str, Any] = {
    "lat": "-22.9133",
    "lon": "-43.2050",
    "name": "Rua Haddock Lobo",
    "display_name": "Rua Haddock Lobo, Estácio, Rio de Janeiro",
    "address": {"road": "Rua Haddock Lobo", "suburb": "Estácio", "city": "Rio de Janeiro"},
}


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def _geocoder(
    handler: Any, clock: _Clock | None = None
) -> tuple[NominatimGeocoder, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        result: httpx.Response = handler(request)
        return result

    c = clock or _Clock()
    geocoder = NominatimGeocoder(
        base_url="https://nominatim.example/",
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(record)),
        user_agent="vambora-test/1.0",
        clock=c,
        sleep=c.sleep,
    )
    return geocoder, seen


def _ok(rows: list[dict[str, Any]]) -> Any:
    return lambda _req: httpx.Response(200, json=rows)


async def test_is_a_geocoder_and_sends_policy_compliant_request() -> None:
    geocoder, seen = _geocoder(_ok([UERJ_ROW]))
    port: Geocoder = geocoder

    (place,) = await port.search("rua sao francisco xavier 524", within=RIO_DE_JANEIRO, limit=3)

    req = seen[0]
    assert req.url.host == "nominatim.example"
    assert req.url.path == "/search"
    assert req.headers["User-Agent"] == "vambora-test/1.0"
    assert req.headers["Accept-Language"].startswith("pt-BR")
    params = dict(req.url.params)
    assert params["q"] == "rua sao francisco xavier 524"
    assert params["format"] == "jsonv2"
    assert params["limit"] == "3"
    assert params["countrycodes"] == "br"
    assert params["bounded"] == "1"
    # viewbox is left,top,right,bottom
    assert params["viewbox"] == "-43.8,-22.74,-43.09,-23.09"

    assert place.label == "Universidade do Estado do Rio de Janeiro - Campus Maracanã"
    assert place.detail == "Rua São Francisco Xavier, 524 · Maracanã · Rio de Janeiro"
    assert place.coordinate.latitude == pytest.approx(-22.9111653)


async def test_repeated_search_is_served_from_cache() -> None:
    geocoder, seen = _geocoder(_ok([STREET_ROW]))
    first = await geocoder.search("Rua Haddock Lobo", within=RIO_DE_JANEIRO, limit=5)
    again = await geocoder.search("rua haddock lobo", within=RIO_DE_JANEIRO, limit=5)
    assert again == first
    assert len(seen) == 1


async def test_cache_entries_expire_after_a_day() -> None:
    clock = _Clock()
    geocoder, seen = _geocoder(_ok([STREET_ROW]), clock)
    await geocoder.search("Rua Haddock Lobo", within=RIO_DE_JANEIRO, limit=5)
    clock.now += 24 * 3600 + 1
    await geocoder.search("Rua Haddock Lobo", within=RIO_DE_JANEIRO, limit=5)
    assert len(seen) == 2


async def test_cache_is_bounded() -> None:
    geocoder, seen = _geocoder(_ok([]))
    for i in range(257):
        await geocoder.search(f"rua {i}", within=RIO_DE_JANEIRO, limit=5)
    await geocoder.search("rua 0", within=RIO_DE_JANEIRO, limit=5)  # evicted -> refetched
    assert len(seen) == 258


async def test_requests_are_spaced_at_least_one_second_apart() -> None:
    clock = _Clock()
    geocoder, _ = _geocoder(_ok([]), clock)
    await geocoder.search("rua um", within=RIO_DE_JANEIRO, limit=5)
    clock.now += 0.25
    await geocoder.search("rua dois", within=RIO_DE_JANEIRO, limit=5)
    assert clock.slept == [pytest.approx(0.75)]


async def test_http_error_is_a_provider_error() -> None:
    geocoder, _ = _geocoder(lambda _req: httpx.Response(429))
    with pytest.raises(ProviderError, match="geocoder failed"):
        await geocoder.search("rua um", within=RIO_DE_JANEIRO, limit=5)


async def test_invalid_json_is_a_provider_error() -> None:
    geocoder, _ = _geocoder(lambda _req: httpx.Response(200, content=b"<html>"))
    with pytest.raises(ProviderError, match="not valid JSON"):
        await geocoder.search("rua um", within=RIO_DE_JANEIRO, limit=5)


def test_parse_rejects_non_array() -> None:
    with pytest.raises(ProviderError, match="not a JSON array"):
        parse_results({"error": "nope"})


def test_parse_labels_streets_and_skips_bad_rows() -> None:
    numbered = {
        **STREET_ROW,
        "name": "",
        "address": {**STREET_ROW["address"], "house_number": "10"},
    }
    no_road = {"lat": "-22.9", "lon": "-43.2", "display_name": "Praça Saens Peña, Tijuca"}
    out = parse_results(
        [
            STREET_ROW,
            numbered,
            no_road,
            {"lat": "x", "lon": "-43.2", "display_name": "bad lat"},
            {"lat": "-99", "lon": "-43.2", "display_name": "out of range"},
            {"lon": "-43.2", "display_name": "missing lat"},
            json.loads('{"lat": "-22.9", "lon": "-43.2", "display_name": "   "}'),
        ]
    )
    assert [(p.label, p.detail) for p in out] == [
        ("Rua Haddock Lobo", "Estácio · Rio de Janeiro"),
        ("Rua Haddock Lobo, 10", "Estácio · Rio de Janeiro"),
        ("Praça Saens Peña", ""),
    ]


def test_bounds_contain_and_validate() -> None:
    assert RIO_DE_JANEIRO.contains(Coordinate(latitude=-22.9116, longitude=-43.2365))
    assert not RIO_DE_JANEIRO.contains(Coordinate(latitude=-23.55, longitude=-46.63))  # SP
    with pytest.raises(InvariantViolation):
        MapBounds(south=1, west=0, north=0, east=1)
