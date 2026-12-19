"""``GtfsLoader.load``: download (with retry) + parse a full GTFS zip.

The zip is built in memory and served through ``httpx.MockTransport`` — no
network."""

from __future__ import annotations

import io
import zipfile
from collections.abc import Callable
from datetime import date

import httpx
import pytest

from vambora.adapters.outbound.providers import gtfs_loader
from vambora.adapters.outbound.providers.gtfs_loader import GtfsLoader
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

URL = "http://gtfs.test/feed.zip"

_FILES: dict[str, str] = {
    "agency.txt": "agency_id,agency_name,agency_url,agency_timezone,agency_lang\n"
    "A,Rio Ônibus,http://x,America/Sao_Paulo,pt\n",
    "routes.txt": "route_id,agency_id,route_short_name,route_long_name,route_type,"
    "route_color,route_text_color\n"
    "R239,A,239,Estácio - UERJ,700,1B5E20,FFFFFF\n"
    "R711,A,711,Linha 711,700,,\n"
    "BAD,A,999,Broken,not-an-int,,\n",
    "stops.txt": "stop_id,stop_code,stop_name,stop_lat,stop_lon,parent_station,"
    "wheelchair_boarding\n"
    "S1,001,Estácio,-22.9133,-43.2050,,1\n"
    "S2,,UERJ,-22.9116,-43.2365,,x\n"
    "S3,,Broken,nan-ish,-43.0,,\n",
    "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n"
    "R239,WK,T1,UERJ,0,SH1\n"
    "R239,WK,T2,,,\n"
    "R239,WK,T3,bad direction,x,\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
    "T1,06:00:00,06:00:30,S1,1\n"
    "T1,25:10:00,25:10:00,S2,2\n"
    "T1,bad,bad,S2,3\n",
    "frequencies.txt": "trip_id,start_time,end_time,headway_secs\n"
    "T1,05:00:00,23:00:00,600\n"
    "T1,05:00:00,23:00:00,ten\n",
    "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,"
    "start_date,end_date\n"
    "WK,1,1,1,1,1,0,0,20260101,20271231\n"
    "BAD,1,1,1,1,1,0,0,2026,20271231\n",
    "calendar_dates.txt": "service_id,date,exception_type\nWK,20261225,2\nWK,notadate,1\n",
    "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n"
    "SH1,-22.9116,-43.2365,2\n"
    "SH1,-22.9133,-43.2050,1\n"
    "SH1,bad,-43.0,3\n"
    "LONELY,-22.9,-43.2,1\n",
    "feed_info.txt": "feed_publisher_name,feed_version\nSMTR,2026-12-01\n",
}


def _zip(files: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, body in files.items():
            # utf-8-sig: real feeds sometimes ship a BOM; the loader strips it.
            zf.writestr(name, body.encode("utf-8-sig"))
    return buf.getvalue()


def _loader(handler: Callable[[httpx.Request], httpx.Response]) -> GtfsLoader:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return GtfsLoader(source_url=URL, http_client=client)


def _serve(body: bytes) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == URL
        return httpx.Response(200, content=body)

    return handler


async def test_load_parses_every_file_and_skips_bad_rows() -> None:
    bundle = await _loader(_serve(_zip(_FILES))).load()

    assert bundle.feed_version == "2026-12-01"
    assert bundle.source_url == URL

    (agency,) = bundle.agencies
    assert agency.name == "Rio Ônibus"
    assert agency.lang == "pt"

    assert [r.route_id for r in bundle.routes] == ["R239", "R711"]
    assert bundle.routes[0].color == "1B5E20"
    assert bundle.routes[1].color is None

    assert [s.stop_id for s in bundle.stops] == ["S1", "S2"]
    assert bundle.stops[0].code == "001"
    assert bundle.stops[0].wheelchair_boarding == 1
    assert bundle.stops[1].wheelchair_boarding is None  # non-int -> None

    assert [t.trip_id for t in bundle.trips] == ["T1", "T2", "T3"]
    assert bundle.trips[1].headsign is None
    assert bundle.trips[1].direction_id is None
    assert bundle.trips[2].direction_id is None  # non-int -> None

    assert [(st.stop_sequence, st.arrival_seconds) for st in bundle.stop_times] == [
        (1, 6 * 3600),
        (2, 25 * 3600 + 600),  # past-midnight service
    ]
    assert bundle.stop_times[0].departure_seconds == 6 * 3600 + 30

    (freq,) = bundle.frequencies
    assert (freq.start_seconds, freq.end_seconds, freq.headway_secs) == (18000, 82800, 600)

    (cal,) = bundle.calendars
    assert cal.monday
    assert not cal.saturday
    assert (cal.start_date, cal.end_date) == (date(2026, 1, 1), date(2027, 12, 31))

    (exc,) = bundle.exceptions
    assert (exc.calendar_date, exc.exception_type) == (date(2026, 12, 25), 2)

    # Points sorted by sequence; the single-point shape is dropped.
    (shape,) = bundle.shapes
    assert shape.shape_id == "SH1"
    assert [p.latitude for p in shape.points] == [-22.9133, -22.9116]


@pytest.mark.parametrize(
    ("feed_info", "expected"),
    [
        (None, "unknown"),
        ("feed_publisher_name,feed_version\n", "unknown"),
        ("feed_publisher_name,feed_version\nSMTR,\n", "unknown"),
    ],
)
async def test_feed_version_fallbacks(feed_info: str | None, expected: str) -> None:
    files = {k: v for k, v in _FILES.items() if k != "feed_info.txt"}
    if feed_info is not None:
        files["feed_info.txt"] = feed_info
    bundle = await _loader(_serve(_zip(files))).load()
    assert bundle.feed_version == expected


async def test_missing_required_file_is_provider_error() -> None:
    files = {k: v for k, v in _FILES.items() if k != "stops.txt"}
    with pytest.raises(ProviderError, match=r"missing required file: stops\.txt"):
        await _loader(_serve(_zip(files))).load()


async def test_non_zip_body_is_provider_error() -> None:
    with pytest.raises(ProviderError, match="not a valid zip"):
        await _loader(_serve(b"<html>nope</html>")).load()


async def test_retries_transient_failures_then_succeeds() -> None:
    body = _zip(_FILES)
    attempts = 0

    def flaky(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise httpx.ConnectError("reset", request=request)
        if attempts == 2:
            return httpx.Response(503)
        if attempts == 3:
            # Server promises more bytes than it sends: a truncated transfer.
            return httpx.Response(200, content=body[:100], headers={"content-length": "999999"})
        return httpx.Response(200, content=body)

    bundle = await _loader(flaky).load()
    assert attempts == 4
    assert bundle.feed_version == "2026-12-01"


async def test_gives_up_after_max_attempts() -> None:
    attempts = 0

    def always_down(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(500)

    with pytest.raises(ProviderError, match="failed after 5 attempts"):
        await _loader(always_down).load()
    assert attempts == gtfs_loader._MAX_ATTEMPTS


@pytest.mark.parametrize(
    ("name", "extra_row"),
    [
        ("trips.txt", "R239,WK,,missing id,0,\n"),
        ("stops.txt", "S9,,Off the map,-123.0,-43.0,,\n"),
    ],
)
async def test_invariant_violating_row_is_skipped_not_fatal(name: str, extra_row: str) -> None:
    files = {**_FILES, name: _FILES[name] + extra_row}
    bundle = await _loader(_serve(_zip(files))).load()
    assert bundle.feed_version == "2026-12-01"
