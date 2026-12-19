"""Unit coverage for use cases whose logic sits above the repositories:
alert-rule registration, trip planning, scheduled arrivals and line realtime."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

import pytest

from tests.unit.fakes import FakeAlertRules, FakeCatalog, FakeRoutingEngine, FakeVehicles
from vambora.application.commands.register_alert_rule import RegisterAlertRule
from vambora.application.queries.get_line_realtime import GetLineRealtime
from vambora.application.queries.get_stop_arrivals import GetStopArrivals
from vambora.application.queries.plan_trip import PlanTrip
from vambora.domain.alerts import AlertError
from vambora.domain.catalog import Route, ScheduledArrival, Stop
from vambora.domain.shared.types import Coordinate
from vambora.domain.tracking import VehiclePosition

pytestmark = pytest.mark.unit

BRT = timezone(timedelta(hours=-3))
HOME = Coordinate(latitude=-22.9133, longitude=-43.2050)
UERJ = Coordinate(latitude=-22.9116, longitude=-43.2365)


def _route(route_id: str, short: str, agency: str = "A") -> Route:
    return Route(
        route_id=route_id,
        agency_id=agency,
        short_name=short,
        long_name=f"Linha {short}",
        route_type=700,
        color=None,
        text_color=None,
    )


def _stop(stop_id: str) -> Stop:
    return Stop(
        stop_id=stop_id,
        code=None,
        name=stop_id,
        coordinate=HOME,
        parent_station=None,
        wheelchair_boarding=None,
    )


def _vehicle(vehicle_id: str, line: str) -> VehiclePosition:
    ts = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    return VehiclePosition(
        vehicle_id=vehicle_id,
        line_id=line,
        recorded_at=ts,
        sent_at=ts,
        received_at=ts,
        coordinate=UERJ,
        speed_kmh=10.0,
        raw={},
    )


# --- RegisterAlertRule -------------------------------------------------------


def _register(catalog: FakeCatalog, rules: FakeAlertRules) -> RegisterAlertRule:
    return RegisterAlertRule(rules=rules, catalog=catalog)


async def test_register_alert_rule_persists_when_refs_exist() -> None:
    catalog = FakeCatalog(routes=[_route("R239", "239")], stops=[_stop("S1")])
    rules = FakeAlertRules()

    rule = await _register(catalog, rules)(
        device_id="dev", line_short_name="239", stop_id="S1", threshold_minutes=5
    )

    assert rule.line_short_name == "239"
    assert await rules.list_for_device("dev") == [rule]


async def test_register_alert_rule_rejects_unknown_stop() -> None:
    catalog = FakeCatalog(routes=[_route("R239", "239")])
    rules = FakeAlertRules()
    with pytest.raises(AlertError, match="unknown stop_id: S1"):
        await _register(catalog, rules)(
            device_id="dev", line_short_name="239", stop_id="S1", threshold_minutes=5
        )
    assert rules.rules == {}


async def test_register_alert_rule_rejects_unknown_line() -> None:
    catalog = FakeCatalog(stops=[_stop("S1")])
    rules = FakeAlertRules()
    with pytest.raises(AlertError, match="unknown line: 711"):
        await _register(catalog, rules)(
            device_id="dev", line_short_name="711", stop_id="S1", threshold_minutes=5
        )
    assert rules.rules == {}


# --- PlanTrip ----------------------------------------------------------------


async def test_plan_trip_passes_through_explicit_departure_in_brt() -> None:
    engine = FakeRoutingEngine()
    depart = datetime(2026, 12, 19, 10, 30, tzinfo=UTC)

    await PlanTrip(engine=engine)(
        origin=HOME, destination=UERJ, depart_at=depart, max_itineraries=2
    )

    (call,) = engine.calls
    assert call.origin == HOME
    assert call.destination == UERJ
    assert call.max_itineraries == 2
    assert call.depart_at == depart  # same instant...
    assert call.depart_at.utcoffset() == timedelta(hours=-3)  # ...expressed in BRT
    assert call.depart_at.hour == 7


async def test_plan_trip_projects_onto_override_date_keeping_time_of_day() -> None:
    engine = FakeRoutingEngine()
    depart = datetime(2026, 12, 19, 8, 15, tzinfo=BRT)

    await PlanTrip(engine=engine, date_override=date(2025, 3, 4))(
        origin=HOME, destination=UERJ, depart_at=depart
    )

    (call,) = engine.calls
    assert (call.depart_at.year, call.depart_at.month, call.depart_at.day) == (2025, 3, 4)
    assert (call.depart_at.hour, call.depart_at.minute) == (8, 15)
    assert call.max_itineraries == 3


async def test_plan_trip_defaults_to_now() -> None:
    engine = FakeRoutingEngine()
    before = datetime.now(UTC)
    result = await PlanTrip(engine=engine)(origin=HOME, destination=UERJ)
    after = datetime.now(UTC)

    assert result == []
    (call,) = engine.calls
    assert before <= call.depart_at <= after
    assert call.depart_at.utcoffset() == timedelta(hours=-3)


# --- GetStopArrivals ---------------------------------------------------------


def _arrival(seconds: int) -> ScheduledArrival:
    return ScheduledArrival(
        arrival_seconds=seconds,
        trip_id="T",
        headsign=None,
        route_id="R239",
        route_short_name="239",
        route_long_name="Linha 239",
        route_color=None,
    )


async def test_stop_arrivals_queries_today_in_brt() -> None:
    catalog = FakeCatalog(arrivals=[_arrival(100), _arrival(200), _arrival(300)])
    before = datetime.now(BRT)
    result = await GetStopArrivals(repository=catalog)("S1", limit=2)
    after = datetime.now(BRT)

    assert [a.arrival_seconds for a in result] == [100, 200]
    (q,) = catalog.arrival_queries
    assert q.stop_id == "S1"
    assert q.limit == 2
    assert q.the_date in {before.date(), after.date()}
    lo = before.hour * 3600 + before.minute * 60 + before.second
    hi = after.hour * 3600 + after.minute * 60 + after.second
    if lo <= hi:  # not straddling midnight
        assert lo <= q.from_seconds <= hi


async def test_stop_arrivals_honours_date_override() -> None:
    catalog = FakeCatalog()
    await GetStopArrivals(repository=catalog, date_override=date(2025, 5, 1))("S1")

    (q,) = catalog.arrival_queries
    assert q.the_date == date(2025, 5, 1)
    assert q.limit == 10
    assert 0 <= q.from_seconds < 24 * 3600


# --- GetLineRealtime ---------------------------------------------------------


async def test_line_realtime_unknown_line_skips_tracking() -> None:
    vehicles = FakeVehicles(live=[_vehicle("B1", "GARAGEM")])
    result = await GetLineRealtime(catalog=FakeCatalog(), tracking=vehicles)("GARAGEM")

    assert result.routes == []
    assert result.vehicles == []
    assert vehicles.live_queries == []


async def test_line_realtime_joins_all_routes_and_live_vehicles() -> None:
    catalog = FakeCatalog(
        routes=[_route("R239", "239", "A"), _route("R239B", "239", "B"), _route("R711", "711")]
    )
    vehicles = FakeVehicles(live=[_vehicle("B1", "239"), _vehicle("B2", "711")])

    result = await GetLineRealtime(catalog=catalog, tracking=vehicles)(
        "239", fresh_seconds=60, limit=5
    )

    assert [r.route_id for r in result.routes] == ["R239", "R239B"]
    assert [v.vehicle_id for v in result.vehicles] == ["B1"]
    assert vehicles.live_queries == [("239", 60, 5)]
