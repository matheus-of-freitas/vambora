"""Address search for picking a commute place ("Casa").

Only runs on an explicit search (no autocomplete): the upstream (OSM
Nominatim) forbids search-as-you-type, and each query leaves the machine.
"""

from __future__ import annotations

from vambora.domain.places import GeocodedPlace, MapBounds
from vambora.domain.places.place import RIO_DE_JANEIRO
from vambora.ports.outbound.geocoder import Geocoder

MIN_QUERY_CHARS = 3
MAX_QUERY_CHARS = 200


class SearchPlaces:
    def __init__(self, *, geocoder: Geocoder, within: MapBounds = RIO_DE_JANEIRO) -> None:
        self._geocoder = geocoder
        self._within = within

    async def __call__(self, query: str, *, limit: int = 5) -> list[GeocodedPlace]:
        q = " ".join(query.split())
        if len(q) < MIN_QUERY_CHARS:
            return []
        results = await self._geocoder.search(q[:MAX_QUERY_CHARS], within=self._within, limit=limit)
        # Defense in depth: never offer a pin outside the service area. OSM
        # splits streets into segments that look identical in a list: keep the
        # best-ranked one per (label, detail).
        seen: set[tuple[str, str]] = set()
        out: list[GeocodedPlace] = []
        for p in results:
            key = (p.label.casefold(), p.detail.casefold())
            if key in seen or not self._within.contains(p.coordinate):
                continue
            seen.add(key)
            out.append(p)
        return out[:limit]
