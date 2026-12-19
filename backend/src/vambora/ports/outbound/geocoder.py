from __future__ import annotations

from typing import Protocol

from vambora.domain.places import GeocodedPlace, MapBounds


class Geocoder(Protocol):
    """Turns a typed address into candidate places (e.g. OSM Nominatim)."""

    async def search(self, query: str, *, within: MapBounds, limit: int) -> list[GeocodedPlace]:
        """Best matches first; ``[]`` when nothing matches inside ``within``."""
        ...
