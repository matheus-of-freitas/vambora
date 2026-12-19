"""Read-model for "which lines take me from A to B without a transfer".

A cheap stand-in for a full trip planner (OTP): one boarding stop near the
origin, one alighting stop near the destination, the same trip visiting the
boarding stop first.
"""

from __future__ import annotations

from dataclasses import dataclass

from vambora.domain.catalog.stop import Stop
from vambora.domain.shared.errors import InvariantViolation

# Average walking speed used to put walking and riding on the same scale.
WALK_SPEED_MPS = 1.2


@dataclass(frozen=True, slots=True)
class DirectLineOption:
    route_id: str
    short_name: str
    long_name: str
    color: str | None
    text_color: str | None
    direction_id: int | None
    headsign: str | None
    board_stop: Stop
    alight_stop: Stop
    walk_to_board_m: float
    walk_from_alight_m: float
    ride_stops: int
    ride_seconds: int

    def __post_init__(self) -> None:
        if self.ride_stops <= 0:
            raise InvariantViolation("alight stop must come after the board stop")
        if self.walk_to_board_m < 0 or self.walk_from_alight_m < 0:
            raise InvariantViolation("walking distances must be non-negative")

    @property
    def walk_seconds(self) -> int:
        return round((self.walk_to_board_m + self.walk_from_alight_m) / WALK_SPEED_MPS)

    @property
    def door_to_door_seconds(self) -> int:
        """Walking + riding, excluding the wait at the stop."""
        return self.walk_seconds + max(self.ride_seconds, 0)
