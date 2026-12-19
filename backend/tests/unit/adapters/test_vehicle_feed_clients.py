"""``fetch`` on both live-vehicle adapters (GTFS-RT and legacy SPPO), with the
upstream served by ``httpx.MockTransport``."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from google.transit import gtfs_realtime_pb2

from vambora.adapters.outbound.providers import gtfs_rt_client
from vambora.adapters.outbound.providers.gtfs_rt_client import GtfsRtVehicleClient
from vambora.adapters.outbound.providers.sppo_client import SppoClient
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
RT_URL = "http://rt.test/vehicle-positions"
SPPO_URL = "http://sppo.test/gps/sppo"

Handler = Callable[[httpx.Request], httpx.Response]


def _client(handler: Handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


# --- GTFS-RT -----------------------------------------------------------------


def _feed(route_id: str = "O0239AAA0A", vehicle_id: str = "B1") -> bytes:
    feed = gtfs_realtime_pb2.FeedMessage()
    feed.header.gtfs_realtime_version = "2.0"
    e = feed.entity.add()
    e.id = vehicle_id
    e.vehicle.vehicle.id = vehicle_id
    e.vehicle.trip.route_id = route_id
    e.vehicle.position.latitude = -22.9116
    e.vehicle.position.longitude = -43.2365
    e.vehicle.position.speed = 5.0
    e.vehicle.timestamp = int((NOW - timedelta(seconds=10)).timestamp())
    payload: bytes = feed.SerializeToString()
    return payload


class _Lookup:
    """Route lookup that counts calls and can be told to fail."""

    def __init__(self, names: Mapping[str, str], *, fail: bool = False) -> None:
        self.names = names
        self.fail = fail
        self.calls = 0

    async def __call__(self) -> Mapping[str, str]:
        self.calls += 1
        if self.fail:
            raise RuntimeError("catalog down")
        return self.names


def _rt(lookup: _Lookup, handler: Handler | None = None) -> GtfsRtVehicleClient:
    body = _feed()
    return GtfsRtVehicleClient(
        url=RT_URL,
        http_client=_client(handler or (lambda _req: httpx.Response(200, content=body))),
        route_lookup=lookup,
        store_raw=False,
    )


async def test_rt_fetch_resolves_line_via_catalog_and_caches_lookup() -> None:
    lookup = _Lookup({"O0239AAA0A": "239-catalog"})
    client = _rt(lookup)

    first = await client.fetch(since=NOW - timedelta(minutes=1), until=NOW)
    second = await client.fetch(since=NOW - timedelta(minutes=1), until=NOW)

    assert [v.line_id for v in first] == ["239-catalog"]
    assert first[0].raw == {}  # store_raw=False
    assert first[0].speed_kmh == pytest.approx(18.0)
    assert [v.vehicle_id for v in second] == ["B1"]
    assert lookup.calls == 1  # cached within the TTL


async def test_rt_route_cache_expires_after_ttl() -> None:
    lookup = _Lookup({"O0239AAA0A": "239"})
    client = _rt(lookup)

    await client.fetch(since=NOW, until=NOW)
    # Age the cache past its TTL (patching time.monotonic would also skew the
    # event loop's clock).
    client._routes_loaded_at -= gtfs_rt_client._ROUTE_CACHE_TTL_S + 1
    await client.fetch(since=NOW, until=NOW)

    assert lookup.calls == 2


async def test_rt_lookup_failure_falls_back_to_route_id_parsing() -> None:
    lookup = _Lookup({}, fail=True)
    positions = await _rt(lookup).fetch(since=NOW, until=NOW)

    assert [v.line_id for v in positions] == ["239"]  # parsed from O0239AAA0A


def _bad_gateway(_request: httpx.Request) -> httpx.Response:
    return httpx.Response(502)


def _timeout(request: httpx.Request) -> httpx.Response:
    raise httpx.ReadTimeout("slow", request=request)


@pytest.mark.parametrize(
    "handler",
    [_bad_gateway, _timeout],
    ids=["http-502", "timeout"],
)
async def test_rt_http_errors_become_provider_error(handler: Handler) -> None:
    with pytest.raises(ProviderError, match="gtfs-rt fetch failed"):
        await _rt(_Lookup({}), handler).fetch(since=NOW, until=NOW)


async def test_rt_garbage_body_is_provider_error() -> None:
    client = _rt(_Lookup({}), lambda _req: httpx.Response(200, content=b"\xff\xfe garbage"))
    with pytest.raises(ProviderError, match="not a valid FeedMessage"):
        await client.fetch(since=NOW, until=NOW)


# --- SPPO --------------------------------------------------------------------


def _sppo_row(**overrides: str) -> dict[str, str]:
    row = {
        "ordem": "B11622",
        "linha": "239",
        "latitude": "-22,9116",
        "longitude": "-43,2365",
        "velocidade": "12",
        "datahora": str(int(NOW.timestamp() * 1000)),
        "datahoraenvio": str(int(NOW.timestamp() * 1000)),
        "datahoraservidor": str(int(NOW.timestamp() * 1000)),
    }
    row.update(overrides)
    return row


def _sppo(handler: Handler) -> SppoClient:
    return SppoClient(base_url=SPPO_URL, http_client=_client(handler))


async def test_sppo_fetch_sends_brt_window_and_parses() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        # Upstream mislabels JSON as HTML; the client must not care.
        return httpx.Response(
            200,
            content=json.dumps([_sppo_row()]).encode(),
            headers={"content-type": "text/html"},
        )

    positions = await _sppo(handler).fetch(since=NOW - timedelta(seconds=45), until=NOW)

    (req,) = seen
    assert req.url.params["dataInicial"] == "2026-12-19 08:59:15"
    assert req.url.params["dataFinal"] == "2026-12-19 09:00:00"
    (pos,) = positions
    assert pos.line_id == "239"
    assert pos.coordinate.latitude == pytest.approx(-22.9116)
    assert pos.recorded_at == NOW


async def test_sppo_non_list_payload_is_empty() -> None:
    client = _sppo(lambda _req: httpx.Response(200, json={"error": "rate limited"}))
    assert await client.fetch(since=NOW, until=NOW) == []


async def test_sppo_invalid_json_is_provider_error() -> None:
    client = _sppo(lambda _req: httpx.Response(200, content=b"<html>oops</html>"))
    with pytest.raises(ProviderError, match="not valid JSON"):
        await client.fetch(since=NOW, until=NOW)


async def test_sppo_http_error_is_provider_error() -> None:
    client = _sppo(lambda _req: httpx.Response(404))
    with pytest.raises(ProviderError, match="sppo fetch failed"):
        await client.fetch(since=NOW, until=NOW)


async def test_sppo_accepts_numeric_and_iso_fields() -> None:
    row: dict[str, object] = {
        **_sppo_row(),
        "latitude": -22.9,
        "longitude": -43.2,
        "velocidade": 0,
        "datahora": NOW.isoformat(),
    }
    client = _sppo(lambda _req: httpx.Response(200, json=[row]))
    (pos,) = await client.fetch(since=NOW, until=NOW)
    assert pos.coordinate.longitude == pytest.approx(-43.2)
    assert pos.recorded_at == NOW


@pytest.mark.parametrize("bad", [{"linha": ""}, {"latitude": "-999"}])
async def test_sppo_invariant_violating_row_is_skipped(bad: dict[str, str]) -> None:
    rows = [_sppo_row(**bad), _sppo_row(ordem="B2")]
    client = _sppo(lambda _req: httpx.Response(200, json=rows))
    positions = await client.fetch(since=NOW, until=NOW)
    assert [p.vehicle_id for p in positions] == ["B2"]
