"""Places found by searching an address (the commute board's "Casa" picker)."""

from __future__ import annotations

from dataclasses import dataclass

from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate


@dataclass(frozen=True, slots=True)
class GeocodedPlace:
    """One address-search result.

    ``label`` is the short line to show (e.g. "Rua São Francisco Xavier, 524");
    ``detail`` the context that tells similar results apart (neighbourhood, city).
    """

    label: str
    detail: str
    coordinate: Coordinate

    def __post_init__(self) -> None:
        if not self.label.strip():
            raise InvariantViolation("place label required")


@dataclass(frozen=True, slots=True)
class MapBounds:
    """Axis-aligned search area (WGS84)."""

    south: float
    west: float
    north: float
    east: float

    def __post_init__(self) -> None:
        if not (self.south < self.north and self.west < self.east):
            raise InvariantViolation("bounds must have south < north and west < east")

    def contains(self, c: Coordinate) -> bool:
        return self.south <= c.latitude <= self.north and self.west <= c.longitude <= self.east


# Município do Rio de Janeiro, with a small margin.
RIO_DE_JANEIRO = MapBounds(south=-23.09, west=-43.80, north=-22.74, east=-43.09)
