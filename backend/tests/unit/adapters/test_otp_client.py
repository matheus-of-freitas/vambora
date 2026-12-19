"""``OtpClient.plan_trip`` against a mocked OTP GraphQL endpoint."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from vambora.adapters.outbound.routing.otp_client import OtpClient
from vambora.domain.routing import TravelMode
from vambora.domain.shared.types import Coordinate
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

HOME = Coordinate(latitude=-22.9133, longitude=-43.2050)
UERJ = Coordinate(latitude=-22.9116, longitude=-43.2365)
DEPART = datetime(2026, 12, 19, 10, 30, tzinfo=UTC)  # 07:30 in Rio

Handler = Callable[[httpx.Request], httpx.Response]

_T0 = int(DEPART.timestamp() * 1000)
_ITINERARY: dict[str, Any] = {
    "startTime": _T0,
    "endTime": _T0 + 20 * 60_000,
    "walkDistance": 120.0,
    "legs": [
        {
            "mode": "BUS",
            "startTime": _T0,
            "endTime": _T0 + 20 * 60_000,
            "distance": 2500.0,
            "from": {"name": "Estácio", "lat": HOME.latitude, "lon": HOME.longitude},
            "to": {"name": "UERJ", "lat": UERJ.latitude, "lon": UERJ.longitude},
            "route": {"shortName": "239", "longName": "Estácio - UERJ"},
            "trip": {"tripHeadsign": "UERJ"},
            "interlineWithPreviousLeg": False,
            "legGeometry": {"points": "_p~iF~ps|U_ulLnnqC"},
        }
    ],
}


def _otp(handler: Handler) -> OtpClient:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return OtpClient(base_url="http://otp.test/", http_client=client)


async def _plan(handler: Handler) -> list[Any]:
    return list(await _otp(handler).plan_trip(origin=HOME, destination=UERJ, depart_at=DEPART))


async def test_plan_trip_posts_brt_variables_and_maps_itineraries() -> None:
    seen: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "POST"
        assert str(request.url) == "http://otp.test/otp/gtfs/v1"
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"data": {"plan": {"itineraries": [_ITINERARY]}}})

    (it,) = await _plan(handler)

    variables = seen[0]["variables"]
    assert variables["date"] == "2026-12-19"
    assert variables["time"] == "07:30:00"
    assert variables["num"] == 3
    assert variables["from"] == {"lat": HOME.latitude, "lon": HOME.longitude}
    assert "plan(" in seen[0]["query"]

    assert it.start_time == DEPART
    (leg,) = it.legs
    assert leg.mode is TravelMode.BUS
    assert leg.route_short_name == "239"
    assert leg.headsign == "UERJ"
    assert len(leg.geometry) == 2


@pytest.mark.parametrize(
    "body",
    [{"data": None}, {"data": {"plan": None}}, {}],
    ids=["null-data", "null-plan", "empty"],
)
async def test_plan_trip_without_plan_is_empty(body: dict[str, Any]) -> None:
    assert await _plan(lambda _req: httpx.Response(200, json=body)) == []


async def test_routing_errors_without_itineraries_is_empty() -> None:
    body = {
        "data": {
            "plan": {
                "itineraries": [],
                "routingErrors": [{"code": "NO_TRANSIT_CONNECTION", "description": "x"}],
            }
        }
    }
    assert await _plan(lambda _req: httpx.Response(200, json=body)) == []


def _timeout(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectTimeout("down", request=request)


@pytest.mark.parametrize(
    ("handler", "match"),
    [
        (lambda _req: httpx.Response(500), "otp plan failed"),
        (_timeout, "otp plan failed"),
        (lambda _req: httpx.Response(200, content=b"not json"), "not valid JSON"),
        (lambda _req: httpx.Response(200, json=[1, 2]), "not a JSON object"),
        (
            lambda _req: httpx.Response(200, json={"errors": [{"message": "bad"}]}),
            "graphql errors",
        ),
    ],
    ids=["http-500", "timeout", "bad-json", "array", "graphql-errors"],
)
async def test_plan_trip_failures_raise_provider_error(handler: Handler, match: str) -> None:
    with pytest.raises(ProviderError, match=match):
        await _plan(handler)
