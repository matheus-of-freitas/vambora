from __future__ import annotations

import pytest

from vambora.application.queries.find_direct_lines import FindDirectLines, best_per_line
from vambora.domain.catalog import DirectLineOption, Stop
from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate

pytestmark = pytest.mark.unit

A = Coordinate(latitude=-22.92, longitude=-43.21)
B = Coordinate(latitude=-22.91, longitude=-43.23)


def _stop(stop_id: str) -> Stop:
    return Stop(
        stop_id=stop_id,
        code=None,
        name=stop_id,
        coordinate=A,
        parent_station=None,
        wheelchair_boarding=None,
    )


def _opt(
    short: str,
    *,
    direction: int = 0,
    board: str = "B1",
    walk: float = 100.0,
    ride_s: int = 300,
    ride_stops: int = 5,
) -> DirectLineOption:
    return DirectLineOption(
        route_id=f"R{short}",
        short_name=short,
        long_name=short,
        color=None,
        text_color=None,
        direction_id=direction,
        headsign=None,
        board_stop=_stop(board),
        alight_stop=_stop("A1"),
        walk_to_board_m=walk,
        walk_from_alight_m=0.0,
        ride_stops=ride_stops,
        ride_seconds=ride_s,
    )


def test_door_to_door_adds_walk_time() -> None:
    o = _opt("239", walk=120.0, ride_s=300)
    assert o.walk_seconds == 100  # 120 m at 1.2 m/s
    assert o.door_to_door_seconds == 400


def test_rejects_alight_before_board() -> None:
    with pytest.raises(InvariantViolation):
        _opt("239", ride_stops=0)


def test_best_per_line_keeps_fastest_pair_and_sorts() -> None:
    slow_239 = _opt("239", board="far", walk=600.0, ride_s=200)  # 500 + 200 = 700
    fast_239 = _opt("239", board="near", walk=60.0, ride_s=400)  # 50 + 400 = 450
    line_711 = _opt("711", walk=0.0, ride_s=420)  # 420
    other_dir = _opt("239", direction=1, walk=0.0, ride_s=900)

    result = best_per_line([slow_239, fast_239, line_711, other_dir])

    assert [(o.short_name, o.direction_id, o.board_stop.stop_id) for o in result] == [
        ("711", 0, "B1"),
        ("239", 0, "near"),
        ("239", 1, "B1"),
    ]


class _FakeCatalog:
    def __init__(self, options: list[DirectLineOption]) -> None:
        self.options = options
        self.calls: list[tuple[Coordinate, Coordinate, int]] = []

    async def direct_line_candidates(
        self, *, origin: Coordinate, destination: Coordinate, radius_m: int
    ) -> list[DirectLineOption]:
        self.calls.append((origin, destination, radius_m))
        return self.options


async def test_query_passes_radius_and_applies_limit() -> None:
    fake = _FakeCatalog([_opt("1"), _opt("2", ride_s=10), _opt("3", ride_s=20)])
    query = FindDirectLines(repository=fake)  # type: ignore[arg-type]

    result = await query(origin=A, destination=B, radius_m=250, limit=2)

    assert fake.calls == [(A, B, 250)]
    assert [o.short_name for o in result] == ["2", "3"]
