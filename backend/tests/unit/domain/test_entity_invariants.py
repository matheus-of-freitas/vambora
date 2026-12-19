"""Every guard in the scheduling/shape/tracking/alert entities rejects the bad
value it names. (Agency/Route/Stop live in catalog/test_catalog_invariants.py.)"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime

import pytest

from vambora.domain.alerts import AlertRule
from vambora.domain.catalog import (
    Frequency,
    ServiceCalendar,
    ServiceException,
    Shape,
    StopTime,
    Trip,
)
from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate
from vambora.domain.tracking import VehiclePosition

pytestmark = pytest.mark.unit

_TS = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
_NAIVE = datetime(2026, 12, 19, 12, 0)
_P = Coordinate(latitude=-22.9, longitude=-43.2)


def _trip(**kw: str) -> Trip:
    base = {"trip_id": "T", "route_id": "R", "service_id": "S"}
    base.update(kw)
    return Trip(headsign=None, direction_id=None, shape_id=None, **base)


def _stop_time(**kw: str | int) -> StopTime:
    base: dict[str, str | int] = {
        "trip_id": "T",
        "stop_sequence": 1,
        "stop_id": "S",
        "arrival_seconds": 0,
        "departure_seconds": 0,
    }
    base.update(kw)
    return StopTime(
        trip_id=str(base["trip_id"]),
        stop_sequence=int(base["stop_sequence"]),
        stop_id=str(base["stop_id"]),
        arrival_seconds=int(base["arrival_seconds"]),
        departure_seconds=int(base["departure_seconds"]),
    )


def _calendar(service_id: str = "S", end: date = date(2027, 1, 1)) -> ServiceCalendar:
    flags = dict.fromkeys(
        ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"), True
    )
    return ServiceCalendar(
        service_id=service_id, start_date=date(2026, 1, 1), end_date=end, **flags
    )


def _vehicle(
    *, recorded: datetime = _TS, sent: datetime = _TS, received: datetime = _TS
) -> VehiclePosition:
    return VehiclePosition(
        vehicle_id="B1",
        line_id="239",
        recorded_at=recorded,
        sent_at=sent,
        received_at=received,
        coordinate=_P,
        speed_kmh=0.0,
        raw={},
    )


def _rule(**kw: str | int) -> AlertRule:
    base: dict[str, str | int] = {
        "device_id": "d",
        "line_short_name": "239",
        "stop_id": "S",
        "threshold_minutes": 5,
    }
    base.update(kw)
    return AlertRule(
        id="r1",
        device_id=str(base["device_id"]),
        line_short_name=str(base["line_short_name"]),
        stop_id=str(base["stop_id"]),
        threshold_minutes=int(base["threshold_minutes"]),
        created_at=_TS,
        last_triggered_at=None,
    )


@pytest.mark.parametrize(
    ("build", "message"),
    [
        (lambda: _trip(trip_id=""), "trip_id required"),
        (lambda: _trip(route_id=""), "route_id required"),
        (lambda: _trip(service_id=""), "service_id required"),
        (lambda: _stop_time(trip_id=""), "trip_id required"),
        (lambda: _stop_time(stop_id=""), "stop_id required"),
        (lambda: _stop_time(stop_sequence=-1), "stop_sequence"),
        (lambda: _stop_time(arrival_seconds=-1), "arrival_seconds"),
        (lambda: _stop_time(departure_seconds=-1), "departure_seconds"),
        (lambda: _calendar(service_id=""), "service_id required"),
        (lambda: _calendar(end=date(2025, 1, 1)), "end_date"),
        (
            lambda: ServiceException(
                service_id="", calendar_date=date(2026, 1, 1), exception_type=1
            ),
            "service_id required",
        ),
        (
            lambda: ServiceException(
                service_id="S", calendar_date=date(2026, 1, 1), exception_type=3
            ),
            "exception_type",
        ),
        (lambda: Frequency(trip_id="", start_seconds=0, end_seconds=1, headway_secs=1), "trip_id"),
        (lambda: Frequency(trip_id="T", start_seconds=-1, end_seconds=1, headway_secs=1), "start"),
        (lambda: Frequency(trip_id="T", start_seconds=5, end_seconds=5, headway_secs=1), "end"),
        (lambda: Frequency(trip_id="T", start_seconds=0, end_seconds=5, headway_secs=0), "headway"),
        (lambda: Shape(shape_id="", points=[_P, _P]), "shape_id required"),
        (lambda: Shape(shape_id="SH", points=[_P]), "at least 2 points"),
        (lambda: _vehicle(sent=_NAIVE), "sent_at"),
        (lambda: _vehicle(received=_NAIVE), "received_at"),
        (lambda: _rule(device_id=""), "device_id"),
        (lambda: _rule(line_short_name=""), "line_short_name"),
        (lambda: _rule(stop_id=""), "stop_id"),
        (lambda: _rule(threshold_minutes=0), "threshold_minutes"),
        (lambda: _rule(threshold_minutes=61), "threshold_minutes"),
    ],
)
def test_invariant_guards(build: Callable[[], object], message: str) -> None:
    with pytest.raises(InvariantViolation, match=message):
        build()


def test_valid_entities_construct() -> None:
    assert _trip().trip_id == "T"
    assert _stop_time().stop_id == "S"
    assert _calendar().monday
    assert Frequency(trip_id="T", start_seconds=0, end_seconds=60, headway_secs=60).trip_id
    assert len(Shape(shape_id="SH", points=[_P, _P]).points) == 2
    assert _vehicle().line_id == "239"
    assert _rule().threshold_minutes == 5
