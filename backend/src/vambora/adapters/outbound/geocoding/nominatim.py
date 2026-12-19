"""OpenStreetMap Nominatim geocoder adapter.

Follows the public instance's usage policy
(https://operations.osmfoundation.org/policies/nominatim/):
- at most 1 request per second (serialized + spaced here),
- an identifying User-Agent (generic app name; no personal contact info),
- results cached, so repeating a search doesn't hit the server again,
- no autocomplete: callers only search on an explicit submit.

Point ``GEOCODER_URL`` at a self-hosted Nominatim (same API) to keep searches
entirely on your own machines.
"""

from __future__ import annotations

import asyncio
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

import httpx

from vambora.domain.places import GeocodedPlace, MapBounds
from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate
from vambora.shared.errors import ProviderError
from vambora.shared.logger import get_logger

_HTTP_TIMEOUT = httpx.Timeout(connect=5.0, read=10.0, write=5.0, pool=5.0)
_MIN_INTERVAL_S = 1.0
_CACHE_SIZE = 256
_CACHE_TTL_S = 24 * 3600.0

log = get_logger("nominatim")

_CacheKey = tuple[str, MapBounds, int]


def parse_results(payload: object) -> list[GeocodedPlace]:
    """Convert a ``format=jsonv2&addressdetails=1`` response, skipping bad rows."""
    if not isinstance(payload, list):
        raise ProviderError("nominatim response was not a JSON array")
    out: list[GeocodedPlace] = []
    for row in payload:
        try:
            out.append(_to_place(row))
        except (KeyError, TypeError, ValueError, InvariantViolation):
            continue
    return out


def _to_place(row: dict[str, Any]) -> GeocodedPlace:
    address: dict[str, str] = row.get("address") or {}
    road = address.get("road") or address.get("pedestrian") or ""
    number = address.get("house_number") or ""
    name = (row.get("name") or "").strip()
    street = f"{road}, {number}" if road and number else road

    if name and name != road:
        label = name
        detail_parts = [street]
    else:
        label = street or str(row["display_name"]).split(",")[0]
        detail_parts = []
    detail_parts += [
        address.get("suburb") or address.get("neighbourhood") or "",
        address.get("city") or address.get("town") or "",
    ]
    return GeocodedPlace(
        label=label,
        detail=" · ".join(p for p in detail_parts if p),
        coordinate=Coordinate(latitude=float(row["lat"]), longitude=float(row["lon"])),
    )


class NominatimGeocoder:
    def __init__(
        self,
        *,
        base_url: str,
        http_client: httpx.AsyncClient,
        user_agent: str,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Any] = asyncio.sleep,
    ) -> None:
        self._url = base_url.rstrip("/") + "/search"
        self._http = http_client
        self._headers = {"User-Agent": user_agent, "Accept-Language": "pt-BR,pt;q=0.9"}
        self._clock = clock
        self._sleep = sleep
        self._lock = asyncio.Lock()
        self._last_call = float("-inf")
        self._cache: OrderedDict[_CacheKey, tuple[float, list[GeocodedPlace]]] = OrderedDict()

    async def search(self, query: str, *, within: MapBounds, limit: int) -> list[GeocodedPlace]:
        key: _CacheKey = (query.casefold(), within, limit)
        cached = self._cache_get(key)
        if cached is not None:
            return cached

        async with self._lock:
            wait = _MIN_INTERVAL_S - (self._clock() - self._last_call)
            if wait > 0:
                await self._sleep(wait)
            try:
                response = await self._http.get(
                    self._url,
                    params={
                        "q": query,
                        "format": "jsonv2",
                        "addressdetails": 1,
                        "limit": limit,
                        "countrycodes": "br",
                        "viewbox": f"{within.west},{within.north},{within.east},{within.south}",
                        "bounded": 1,
                    },
                    headers=self._headers,
                    timeout=_HTTP_TIMEOUT,
                )
                response.raise_for_status()
                payload = response.json()
            except httpx.HTTPError as exc:
                raise ProviderError(f"geocoder failed: {exc}") from exc
            except ValueError as exc:
                raise ProviderError("geocoder response was not valid JSON") from exc
            finally:
                self._last_call = self._clock()

        places = parse_results(payload)
        self._cache_put(key, places)
        log.info("nominatim.search", results=len(places))  # never log the query
        return places

    def _cache_get(self, key: _CacheKey) -> list[GeocodedPlace] | None:
        hit = self._cache.get(key)
        if hit is None:
            return None
        stored_at, places = hit
        if self._clock() - stored_at > _CACHE_TTL_S:
            del self._cache[key]
            return None
        self._cache.move_to_end(key)
        return places

    def _cache_put(self, key: _CacheKey, places: list[GeocodedPlace]) -> None:
        self._cache[key] = (self._clock(), places)
        self._cache.move_to_end(key)
        while len(self._cache) > _CACHE_SIZE:
            self._cache.popitem(last=False)
