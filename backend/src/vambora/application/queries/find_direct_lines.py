"""Direct (no-transfer) bus lines between two places.

Works off the static GTFS catalog only, so it needs no trip planner. For each
line and direction, keep the board/alight pair with the shortest walk + ride.
"""

from __future__ import annotations

from vambora.domain.catalog import DirectLineOption
from vambora.domain.shared.types import Coordinate
from vambora.ports.outbound.repositories import CatalogRepository


class FindDirectLines:
    def __init__(self, *, repository: CatalogRepository) -> None:
        self._repository = repository

    async def __call__(
        self,
        *,
        origin: Coordinate,
        destination: Coordinate,
        radius_m: int = 400,
        limit: int = 20,
    ) -> list[DirectLineOption]:
        candidates = await self._repository.direct_line_candidates(
            origin=origin, destination=destination, radius_m=radius_m
        )
        return best_per_line(candidates)[:limit]


def best_per_line(candidates: list[DirectLineOption]) -> list[DirectLineOption]:
    """One option per (route, direction), fastest door-to-door first."""
    best: dict[tuple[str, int | None], DirectLineOption] = {}
    for c in candidates:
        key = (c.route_id, c.direction_id)
        current = best.get(key)
        if current is None or _rank(c) < _rank(current):
            best[key] = c
    return sorted(best.values(), key=_rank)


def _rank(o: DirectLineOption) -> tuple[int, float, str]:
    return (o.door_to_door_seconds, o.walk_to_board_m, o.short_name)
