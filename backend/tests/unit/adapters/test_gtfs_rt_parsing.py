from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from google.transit import gtfs_realtime_pb2

from vambora.adapters.outbound.providers.gtfs_rt_client import parse_feed, short_name_from_route_id
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)


def _feed(*vehicles: tuple[str, str, float, int]) -> bytes:
    """(vehicle_id, route_id, speed m/s, age seconds)"""
    feed = gtfs_realtime_pb2.FeedMessage()
    feed.header.gtfs_realtime_version = "2.0"
    for vid, route_id, speed, age in vehicles:
        e = feed.entity.add()
        e.id = vid
        e.vehicle.vehicle.id = vid
        e.vehicle.trip.route_id = route_id
        e.vehicle.trip.trip_id = f"trip-{vid}"
        e.vehicle.position.latitude = -22.9116
        e.vehicle.position.longitude = -43.2365
        e.vehicle.position.speed = speed
        e.vehicle.timestamp = int((NOW - timedelta(seconds=age)).timestamp())
    payload: bytes = feed.SerializeToString()
    return payload


@pytest.mark.parametrize(
    ("route_id", "expected"),
    [
        ("O0711AAA0A", "711"),
        ("O0239AAA0A", "239"),
        ("O0813AAN0A", "813"),
        ("WEIRD", "WEIRD"),
    ],
)
def test_short_name_from_route_id(route_id: str, expected: str) -> None:
    assert short_name_from_route_id(route_id) == expected


def test_parse_maps_route_converts_speed_and_drops_stale() -> None:
    payload = _feed(
        ("C47001", "O0711AAA0A", 10.0, 20),
        ("C47002", "LECD150X", 0.0, 30),
        ("C47003", "O0239AAA0A", 5.0, 900),  # 15 min old: stale
    )
    out = parse_feed(
        payload,
        route_names={"LECD150X": "LECD150"},
        now=NOW,
        max_age=timedelta(minutes=5),
    )

    assert [(p.vehicle_id, p.line_id) for p in out] == [
        ("C47001", "711"),  # catalog miss -> parsed from the SMTR id
        ("C47002", "LECD150"),  # catalog hit
    ]
    assert out[0].speed_kmh == pytest.approx(36.0)
    assert out[0].received_at == NOW - timedelta(seconds=20)
    assert out[0].raw["trip_id"] == "trip-C47001"


def test_parse_can_skip_raw_payload() -> None:
    out = parse_feed(
        _feed(("C1", "O0711AAA0A", 1.0, 0)),
        route_names={},
        now=NOW,
        max_age=timedelta(minutes=5),
        store_raw=False,
    )
    assert out[0].raw == {}


def test_parse_rejects_garbage() -> None:
    with pytest.raises(ProviderError):
        parse_feed(b"<html>not protobuf", route_names={}, now=NOW, max_age=timedelta(minutes=5))
