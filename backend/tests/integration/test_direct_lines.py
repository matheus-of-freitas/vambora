"""Integration coverage for ``direct_line_candidates`` + ``FindDirectLines``:
the PostGIS radius filter and the "board before alight" ordering rule."""

from __future__ import annotations

from datetime import date

import pytest

from vambora.adapters.outbound.persistence.repositories.catalog import (
    PostgresCatalogRepository,
)
from vambora.application.queries.find_direct_lines import FindDirectLines
from vambora.domain.catalog import (
    Agency,
    Route,
    ServiceCalendar,
    Stop,
    StopTime,
    Trip,
)
from vambora.domain.shared.types import Coordinate
from vambora.ports.outbound.gtfs_provider import GtfsBundle

pytestmark = pytest.mark.integration

HOME = Coordinate(latitude=-22.9198, longitude=-43.2151)
UERJ = Coordinate(latitude=-22.9116, longitude=-43.2365)


def _stop(stop_id: str, lat: float, lon: float) -> Stop:
    return Stop(
        stop_id=stop_id,
        code=None,
        name=stop_id,
        coordinate=Coordinate(latitude=lat, longitude=lon),
        parent_station=None,
        wheelchair_boarding=None,
    )


def _route(route_id: str, short: str) -> Route:
    return Route(
        route_id=route_id,
        agency_id="A",
        short_name=short,
        long_name=f"Linha {short}",
        route_type=700,
        color=None,
        text_color=None,
    )


def _trip(trip_id: str, route_id: str, direction: int) -> Trip:
    return Trip(
        trip_id=trip_id,
        route_id=route_id,
        service_id="ALL",
        headsign=f"{route_id}-{direction}",
        direction_id=direction,
        shape_id=None,
    )


def _times(trip_id: str, stop_ids: list[str]) -> list[StopTime]:
    return [
        StopTime(
            trip_id=trip_id,
            stop_sequence=i + 1,
            stop_id=s,
            arrival_seconds=i * 120,
            departure_seconds=i * 120,
        )
        for i, s in enumerate(stop_ids)
    ]


def _bundle() -> GtfsBundle:
    # HOME_A (~0 m from HOME) and HOME_B (~250 m) both near home; UERJ_S at UERJ;
    # MID in between (outside both radii); FAR well outside everything.
    stops = [
        _stop("HOME_A", -22.9198, -43.2151),
        _stop("HOME_B", -22.9198, -43.2175),
        _stop("MID", -22.9150, -43.2250),
        _stop("UERJ_S", -22.9116, -43.2365),
        _stop("FAR", -22.9800, -43.2000),
    ]
    trips = [
        _trip("T239_0", "R239", 0),  # home -> uerj
        _trip("T239_1", "R239", 1),  # uerj -> home (reverse)
        _trip("T711_0", "R711", 0),  # home_b -> uerj (longer walk)
        _trip("T999_0", "R999", 0),  # far -> mid: never near both places
    ]
    stop_times = [
        *_times("T239_0", ["HOME_A", "MID", "UERJ_S"]),
        *_times("T239_1", ["UERJ_S", "MID", "HOME_A"]),
        *_times("T711_0", ["HOME_B", "HOME_A", "MID", "UERJ_S"]),
        *_times("T999_0", ["FAR", "MID"]),
    ]
    return GtfsBundle(
        feed_version="direct-01",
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
        routes=[_route("R239", "239"), _route("R711", "711"), _route("R999", "999")],
        stops=stops,
        trips=trips,
        stop_times=stop_times,
        frequencies=[],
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
                start_date=date(2026, 1, 1),
                end_date=date(2027, 12, 31),
            )
        ],
        exceptions=[],
        shapes=[],
    )


async def test_candidates_respect_direction_and_radius(db) -> None:  # type: ignore[no-untyped-def]
    repo = PostgresCatalogRepository(db)
    await repo.replace_all(_bundle())

    candidates = await repo.direct_line_candidates(origin=HOME, destination=UERJ, radius_m=400)
    pairs = {(c.short_name, c.direction_id, c.board_stop.stop_id) for c in candidates}

    # 239 only in direction 0 (the reverse trip visits UERJ first).
    assert ("239", 0, "HOME_A") in pairs
    assert not any(short == "239" and d == 1 for short, d, _ in pairs)
    # 711 can be boarded at either home stop.
    assert {("711", 0, "HOME_A"), ("711", 0, "HOME_B")} <= pairs
    # 999 never reaches UERJ.
    assert not any(short == "999" for short, _, _ in pairs)


async def test_find_direct_lines_keeps_best_pair_per_line(db) -> None:  # type: ignore[no-untyped-def]
    repo = PostgresCatalogRepository(db)
    await repo.replace_all(_bundle())

    options = await FindDirectLines(repository=repo)(origin=HOME, destination=UERJ)

    assert [o.short_name for o in options] == ["239", "711"]
    by_line = {o.short_name: o for o in options}
    # Boarding 711 at HOME_A (0 m walk, 2 stops) beats HOME_B (250 m, 3 stops).
    assert by_line["711"].board_stop.stop_id == "HOME_A"
    assert by_line["711"].ride_stops == 2
    assert by_line["239"].alight_stop.stop_id == "UERJ_S"
    assert by_line["239"].ride_seconds == 240

    back = await FindDirectLines(repository=repo)(origin=UERJ, destination=HOME)
    assert [(o.short_name, o.direction_id) for o in back] == [("239", 1)]
