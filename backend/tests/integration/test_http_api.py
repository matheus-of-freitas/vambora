"""End-to-end HTTP coverage: the real FastAPI app, the real composition root
(``build_container``) and a real migrated Postgres from testcontainers.

Only the outbound *network* adapters are kept off the wire: nothing here calls
the GTFS-RT feed or OTP, and the one endpoint that would download a GTFS zip
(``/admin/catalog/import``) gets its use case swapped for one backed by an
in-memory provider.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI

from vambora.adapters.inbound.http.app import create_app
from vambora.adapters.inbound.http.dependencies import Container
from vambora.adapters.outbound.persistence.repositories.catalog import (
    PostgresCatalogRepository,
)
from vambora.adapters.outbound.persistence.repositories.vehicle_positions import (
    PostgresVehiclePositionRepository,
)
from vambora.adapters.outbound.persistence.unit_of_work import Database
from vambora.application.commands.import_gtfs_catalog import ImportGtfsCatalog
from vambora.application.queries.plan_trip import PlanTrip
from vambora.domain.catalog import (
    Agency,
    Frequency,
    Route,
    ServiceCalendar,
    Shape,
    Stop,
    StopTime,
    Trip,
)
from vambora.domain.routing import Itinerary, Leg, TravelMode
from vambora.domain.shared.types import Coordinate
from vambora.domain.tracking import VehiclePosition
from vambora.ports.outbound.gtfs_provider import GtfsBundle
from vambora.shared.config import Settings

pytestmark = pytest.mark.integration

ADMIN_TOKEN = "s3cret"

# Casa (Estácio) and UERJ, as in the commute board.
HOME = Coordinate(latitude=-22.9133, longitude=-43.2050)
UERJ = Coordinate(latitude=-22.9116, longitude=-43.2365)


def _stop(stop_id: str, coord: Coordinate, name: str) -> Stop:
    return Stop(
        stop_id=stop_id,
        code=None,
        name=name,
        coordinate=coord,
        parent_station=None,
        wheelchair_boarding=None,
    )


def _bundle(feed_version: str = "api-01") -> GtfsBundle:
    """Line 239 runs HOME -> MID -> UERJ on a straight-ish shape, every 10
    minutes around the clock, every day — so ``/arrivals`` always has a next
    departure regardless of when the suite runs."""
    mid = Coordinate(latitude=-22.9157, longitude=-43.2258)
    shape_pts = [HOME, mid, UERJ]
    return GtfsBundle(
        feed_version=feed_version,
        source_url="memory://",
        agencies=[
            Agency(
                agency_id="A",
                name="Agency",
                url="http://x",
                timezone="America/Sao_Paulo",
                lang="pt",
            )
        ],
        routes=[
            Route(
                route_id="R239",
                agency_id="A",
                short_name="239",
                long_name="Estácio - UERJ",
                route_type=700,
                color="1B5E20",
                text_color="FFFFFF",
            ),
            Route(
                route_id="R711",
                agency_id="A",
                short_name="711",
                long_name="Linha 711",
                route_type=700,
                color=None,
                text_color=None,
            ),
        ],
        stops=[
            _stop("HOME_S", HOME, "Estácio"),
            _stop("MID_S", mid, "Meio"),
            _stop("UERJ_S", UERJ, "UERJ"),
        ],
        trips=[
            Trip(
                trip_id="T239",
                route_id="R239",
                service_id="ALL",
                headsign="UERJ",
                direction_id=0,
                shape_id="SH239",
            )
        ],
        stop_times=[
            StopTime(
                trip_id="T239",
                stop_sequence=i + 1,
                stop_id=sid,
                arrival_seconds=i * 300,
                departure_seconds=i * 300,
            )
            for i, sid in enumerate(["HOME_S", "MID_S", "UERJ_S"])
        ],
        frequencies=[
            Frequency(trip_id="T239", start_seconds=0, end_seconds=30 * 3600, headway_secs=600)
        ],
        calendars=[
            ServiceCalendar(
                service_id="ALL",
                monday=True,
                tuesday=True,
                wednesday=True,
                thursday=True,
                friday=True,
                saturday=True,
                sunday=True,
                start_date=date(2020, 1, 1),
                end_date=date(2099, 12, 31),
            )
        ],
        exceptions=[],
        shapes=[Shape(shape_id="SH239", points=shape_pts)],
    )


def _position(vehicle_id: str, coord: Coordinate, *, age_seconds: int) -> VehiclePosition:
    ts = datetime.now(UTC) - timedelta(seconds=age_seconds)
    return VehiclePosition(
        vehicle_id=vehicle_id,
        line_id="239",
        recorded_at=ts,
        sent_at=ts,
        received_at=ts,
        coordinate=coord,
        speed_kmh=20.0,
        raw={"ordem": vehicle_id},
    )


class _InMemoryGtfs:
    """``GtfsProvider`` that hands back a prebuilt bundle (no download)."""

    def __init__(self, bundle: GtfsBundle) -> None:
        self._bundle = bundle

    async def load(self) -> GtfsBundle:
        return self._bundle


def _settings(async_url: str, snapshot_dir: Path, **overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "database_url": async_url,
        "gtfs_url": "http://gtfs.invalid/feed.zip",
        "gtfs_rt_vehicles_url": "http://gtfs-rt.invalid/vehicle-positions",
        "otp_url": "http://otp.invalid",
        "snapshot_dir": str(snapshot_dir),
        "environment": "local",
        "routing_enabled": False,
    }
    base.update(overrides)
    return Settings.model_construct(**base)


@dataclass
class Api:
    client: httpx.AsyncClient
    container: Container


@asynccontextmanager
async def _serve(settings: Settings) -> AsyncIterator[Api]:
    """Run the app's own lifespan (which calls the real ``build_container``)
    and talk to it in-process over ASGI."""
    app: FastAPI = create_app(settings)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://api") as client:
            yield Api(client=client, container=app.state.container)


@pytest_asyncio.fixture
async def seeded(db: Database) -> Database:
    await PostgresCatalogRepository(db).replace_all(_bundle())
    await PostgresVehiclePositionRepository(db).upsert_many(
        [
            # On the 239 shape between MID and UERJ: approaching UERJ_S, past HOME_S.
            _position("B239A", Coordinate(latitude=-22.9140, longitude=-43.2300), age_seconds=5),
            # An older fix for the same bus, for /vehicles/{id} history.
            _position("B239A", Coordinate(latitude=-22.9180, longitude=-43.2190), age_seconds=60),
        ]
    )
    return db


@pytest_asyncio.fixture
async def api(seeded: Database, async_url: str, tmp_path: Path) -> AsyncIterator[Api]:
    async with _serve(_settings(async_url, tmp_path)) as served:
        yield served


async def test_health(api: Api) -> None:
    resp = await api.client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}


async def test_lines_list_and_filter(api: Api) -> None:
    resp = await api.client.get("/lines")
    assert resp.status_code == 200
    assert {r["short_name"] for r in resp.json()} == {"239", "711"}

    resp = await api.client.get("/lines", params={"agency_id": "nope"})
    assert resp.json() == []

    assert (await api.client.get("/lines", params={"limit": 0})).status_code == 422


async def test_line_realtime(api: Api) -> None:
    resp = await api.client.get("/lines/239/realtime")
    assert resp.status_code == 200
    body = resp.json()
    assert [r["route_id"] for r in body["routes"]] == ["R239"]
    assert [v["vehicle_id"] for v in body["vehicles"]] == ["B239A"]

    # Known line, no live buses.
    resp = await api.client.get("/lines/711/realtime")
    assert resp.status_code == 200
    assert resp.json()["vehicles"] == []

    assert (await api.client.get("/lines/GARAGEM/realtime")).status_code == 404


async def test_line_shape(api: Api) -> None:
    resp = await api.client.get("/lines/239/shape")
    assert resp.status_code == 200
    geo = resp.json()
    assert geo["type"] == "FeatureCollection"
    (feature,) = geo["features"]
    assert feature["geometry"]["type"] == "LineString"
    coords = feature["geometry"]["coordinates"]
    # GeoJSON order is [lon, lat].
    assert coords[0] == pytest.approx([HOME.longitude, HOME.latitude])
    assert len(coords) == 3

    assert (await api.client.get("/lines/711/shape")).status_code == 404


async def test_line_stats(api: Api) -> None:
    resp = await api.client.get("/lines/239/stats", params={"hours": 6})
    assert resp.status_code == 200
    assert isinstance(resp.json(), list)
    assert (await api.client.get("/lines/239/stats", params={"hours": 0})).status_code == 422


async def test_stops_nearby(api: Api) -> None:
    resp = await api.client.get(
        "/stops/nearby",
        params={"lat": HOME.latitude, "lon": HOME.longitude, "radius_m": 200},
    )
    assert resp.status_code == 200
    assert [s["stop_id"] for s in resp.json()] == ["HOME_S"]

    bad = await api.client.get("/stops/nearby", params={"lat": 100, "lon": 0})
    assert bad.status_code == 422


async def test_stop_by_id(api: Api) -> None:
    resp = await api.client.get("/stops/UERJ_S")
    assert resp.status_code == 200
    assert resp.json()["name"] == "UERJ"
    assert (await api.client.get("/stops/NOPE")).status_code == 404


async def test_stop_arrivals_projects_frequencies_onto_today(api: Api) -> None:
    resp = await api.client.get("/stops/MID_S/arrivals", params={"limit": 3})
    assert resp.status_code == 200
    arrivals = resp.json()
    assert len(arrivals) == 3
    assert {a["route_short_name"] for a in arrivals} == {"239"}

    assert (await api.client.get("/stops/NOPE/arrivals")).json() == []


async def test_stop_predictions(api: Api) -> None:
    # B239A sits between MID and UERJ on the shape, so it is approaching UERJ_S...
    resp = await api.client.get("/stops/UERJ_S/predictions")
    assert resp.status_code == 200
    preds = resp.json()
    assert [p["vehicle_id"] for p in preds] == ["B239A"]
    assert preds[0]["line_short_name"] == "239"
    assert preds[0]["eta_seconds"] > 0

    # ...and already past HOME_S.
    assert (await api.client.get("/stops/HOME_S/predictions")).json() == []


async def test_vehicles_live_and_history(api: Api) -> None:
    resp = await api.client.get("/vehicles", params={"line_id": "239"})
    assert resp.status_code == 200
    (live,) = resp.json()
    assert live["vehicle_id"] == "B239A"

    assert (await api.client.get("/vehicles", params={"line_id": "711"})).json() == []

    history = await api.client.get("/vehicles/B239A", params={"limit": 10})
    assert history.status_code == 200
    assert len(history.json()) == 2

    assert (await api.client.get("/vehicles/NOPE")).status_code == 404


async def test_direct_lines_home_to_uerj_and_back(api: Api) -> None:
    params = {
        "from_lat": HOME.latitude,
        "from_lon": HOME.longitude,
        "to_lat": UERJ.latitude,
        "to_lon": UERJ.longitude,
    }
    resp = await api.client.get("/trips/direct", params=params)
    assert resp.status_code == 200
    (option,) = resp.json()
    assert option["short_name"] == "239"
    assert option["board_stop"]["stop_id"] == "HOME_S"
    assert option["alight_stop"]["stop_id"] == "UERJ_S"

    # The seeded trip only runs one way.
    back = {
        "from_lat": UERJ.latitude,
        "from_lon": UERJ.longitude,
        "to_lat": HOME.latitude,
        "to_lon": HOME.longitude,
    }
    assert (await api.client.get("/trips/direct", params=back)).json() == []

    too_wide = await api.client.get("/trips/direct", params={**params, "radius_m": 5000})
    assert too_wide.status_code == 422


async def test_trip_plan_is_gated_when_routing_disabled(api: Api) -> None:
    resp = await api.client.post(
        "/trips/plan",
        json={
            "origin": {"lat": HOME.latitude, "lon": HOME.longitude},
            "destination": {"lat": UERJ.latitude, "lon": UERJ.longitude},
        },
    )
    assert resp.status_code == 503


class _ScriptedRoutingEngine:
    """``RoutingEngine`` standing in for OTP: one two-bus itinerary (239 -> 711)
    with a 2-minute connection, so the planner flags it as tight."""

    def __init__(self) -> None:
        self.calls: list[datetime] = []

    async def plan_trip(
        self,
        *,
        origin: Coordinate,
        destination: Coordinate,
        depart_at: datetime,
        max_itineraries: int = 3,
    ) -> list[Itinerary]:
        self.calls.append(depart_at)
        t0 = datetime(2026, 12, 19, 10, 0, tzinfo=UTC)

        def bus(short: str, start_min: int, end_min: int, a: Coordinate, b: Coordinate) -> Leg:
            return Leg(
                mode=TravelMode.BUS,
                start_time=t0 + timedelta(minutes=start_min),
                end_time=t0 + timedelta(minutes=end_min),
                distance_m=1000.0,
                from_name="a",
                from_coordinate=a,
                to_name="b",
                to_coordinate=b,
                geometry=(a, b),
                route_short_name=short,
            )

        mid = Coordinate(latitude=-22.9157, longitude=-43.2258)
        return [
            Itinerary(
                start_time=t0,
                end_time=t0 + timedelta(minutes=25),
                walk_distance_m=50.0,
                legs=(bus("239", 0, 10, origin, mid), bus("711", 12, 25, mid, destination)),
            )
        ]


async def test_trip_plan_maps_engine_itineraries(
    seeded: Database, async_url: str, tmp_path: Path
) -> None:
    engine = _ScriptedRoutingEngine()
    async with _serve(_settings(async_url, tmp_path, routing_enabled=True)) as api:
        api.container.plan_trip = PlanTrip(engine=engine)
        resp = await api.client.post(
            "/trips/plan",
            json={
                "origin": {"lat": HOME.latitude, "lon": HOME.longitude},
                "destination": {"lat": UERJ.latitude, "lon": UERJ.longitude},
                "depart_at": "2026-12-19T07:00:00-03:00",
                "max_itineraries": 1,
            },
        )

    assert resp.status_code == 200
    (it,) = resp.json()
    assert it["duration_s"] == 25 * 60
    assert it["transfers"] == 1
    assert [leg["route_short_name"] for leg in it["legs"]] == ["239", "711"]
    assert it["legs"][0]["geometry"][0] == pytest.approx([HOME.longitude, HOME.latitude])
    (conn,) = it["connections"]
    assert (conn["from_route"], conn["to_route"], conn["kind"]) == ("239", "711", "TIGHT")
    assert conn["wait_minutes"] == 2
    assert engine.calls == [datetime(2026, 12, 19, 10, 0, tzinfo=UTC)]


async def test_alert_rules_crud(api: Api) -> None:
    create = await api.client.post(
        "/alerts/rules",
        json={
            "device_id": "dev-1",
            "line_short_name": "239",
            "stop_id": "HOME_S",
            "threshold_minutes": 7,
        },
    )
    assert create.status_code == 201
    rule = create.json()
    assert rule["threshold_minutes"] == 7

    listed = await api.client.get("/alerts/rules", params={"device_id": "dev-1"})
    assert [r["id"] for r in listed.json()] == [rule["id"]]
    other = await api.client.get("/alerts/rules", params={"device_id": "dev-2"})
    assert other.json() == []
    assert (await api.client.get("/alerts/rules")).status_code == 422

    assert (await api.client.delete(f"/alerts/rules/{rule['id']}")).status_code == 204
    assert (await api.client.delete(f"/alerts/rules/{rule['id']}")).status_code == 404


@pytest.mark.parametrize(
    ("line", "stop", "detail"),
    [("239", "NOPE", "unknown stop_id"), ("999", "HOME_S", "unknown line")],
)
async def test_alert_rule_rejects_unknown_refs(api: Api, line: str, stop: str, detail: str) -> None:
    resp = await api.client.post(
        "/alerts/rules",
        json={
            "device_id": "dev-1",
            "line_short_name": line,
            "stop_id": stop,
            "threshold_minutes": 5,
        },
    )
    assert resp.status_code == 400
    assert detail in resp.json()["detail"]


async def test_snapshots_build_then_download(api: Api) -> None:
    assert (await api.client.get("/snapshots/latest")).status_code == 404

    built = await api.client.post("/admin/snapshots/build")
    assert built.status_code == 200
    manifest = built.json()
    assert manifest["route_count"] == 2
    assert manifest["stop_count"] == 3

    latest = await api.client.get("/snapshots/latest")
    assert latest.status_code == 200
    assert latest.json()["version"] == manifest["version"]

    download = await api.client.get(f"/snapshots/{manifest['version']}")
    assert download.status_code == 200
    assert download.headers["content-encoding"] == "gzip"
    # httpx inflates Content-Encoding: gzip transparently, like the browser.
    bundle = json.loads(download.content)
    assert isinstance(bundle, dict)

    assert (await api.client.get("/snapshots/does-not-exist")).status_code == 404
    assert (await api.client.get("/snapshots/..%2Fetc")).status_code == 404


async def test_admin_catalog_import_local(api: Api) -> None:
    c = api.container
    c.import_gtfs_catalog = ImportGtfsCatalog(
        provider=_InMemoryGtfs(_bundle("api-02")), repository=c.catalog_repository
    )
    resp = await api.client.post("/admin/catalog/import")
    assert resp.status_code == 200
    assert resp.json() == {"feed_version": "api-02", "agencies": 1, "routes": 2, "stops": 3}
    assert await c.catalog_repository.latest_feed_version() == "api-02"


async def test_admin_token_gate_off_local(seeded: Database, async_url: str, tmp_path: Path) -> None:
    settings = _settings(async_url, tmp_path, environment="production", admin_token=ADMIN_TOKEN)
    async with _serve(settings) as api:
        assert (await api.client.post("/admin/snapshots/build")).status_code == 403
        wrong = await api.client.post("/admin/snapshots/build", headers={"X-Admin-Token": "x"})
        assert wrong.status_code == 403
        ok = await api.client.post("/admin/snapshots/build", headers={"X-Admin-Token": ADMIN_TOKEN})
        assert ok.status_code == 200

    settings = _settings(async_url, tmp_path, environment="production", admin_token="")
    async with _serve(settings) as api:
        resp = await api.client.post(
            "/admin/catalog/import", headers={"X-Admin-Token": ADMIN_TOKEN}
        )
        assert resp.status_code == 503


async def test_sppo_feed_selection_builds_legacy_client(
    seeded: Database, async_url: str, tmp_path: Path
) -> None:
    from vambora.adapters.outbound.providers.sppo_client import SppoClient

    async with _serve(_settings(async_url, tmp_path, vehicle_feed="sppo")) as api:
        assert isinstance(api.container.sppo, SppoClient)
        assert (await api.client.get("/health")).json() == {"ok": True}


async def test_gtfs_rt_route_lookup_reads_catalog(api: Api) -> None:
    """The composition root wires the GTFS-RT client's route lookup to the
    catalog; exercise that closure without touching the network."""
    from vambora.adapters.outbound.providers.gtfs_rt_client import GtfsRtVehicleClient

    client = api.container.sppo
    assert isinstance(client, GtfsRtVehicleClient)
    names = await client._route_names()
    assert names == {"R239": "239", "R711": "711"}
