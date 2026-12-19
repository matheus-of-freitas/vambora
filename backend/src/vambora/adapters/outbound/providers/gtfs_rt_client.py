"""GTFS-Realtime vehicle-positions adapter (SMTR's replacement for the SPPO API).

The legacy JSON endpoint (``dados.mobilidade.rio/gps/sppo``) was deprecated in
Oct 2026 and returns 404 since its Nov 2026 shutdown. The replacement is a
keyless GTFS-RT 2.0 protobuf feed:
``https://dados.mobilidade.rio/gtfs/realtime/onibus/vehicle-positions``.

Differences that matter to the rest of the system:
- ``FULL_DATASET``: each fetch is the latest fix per vehicle, so there's no
  date-range window. Fixes older than ``max_age`` are dropped as stale.
- Vehicles carry a GTFS ``route_id`` (e.g. ``O0711AAA0A``), but tracking is
  keyed by the line's ``short_name`` (``711``). The adapter resolves it
  through a route lookup that the static catalog provides.
- One timestamp per fix: it fills recorded/sent/received alike.
- Speed is in m/s.
"""

from __future__ import annotations

import re
import time
from collections.abc import Awaitable, Callable, Mapping
from datetime import UTC, datetime, timedelta

import httpx
from google.protobuf.message import DecodeError
from google.transit import gtfs_realtime_pb2

from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate
from vambora.domain.tracking import VehiclePosition
from vambora.shared.errors import ProviderError
from vambora.shared.logger import get_logger

_HTTP_TIMEOUT = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)
_ROUTE_CACHE_TTL_S = 3600.0
# Fallback when the catalog doesn't know a route id: SMTR ids look like
# "O" + zero-padded line + variant suffix, e.g. O0711AAA0A -> 711, O0813AAN0A -> 813.
_SMTR_ROUTE_ID = re.compile(r"^O0*([0-9A-Z]+?)[A-Z]{3}[0-9][A-Z]$")

RouteLookup = Callable[[], Awaitable[Mapping[str, str]]]

log = get_logger("gtfs_rt")


def short_name_from_route_id(route_id: str) -> str:
    m = _SMTR_ROUTE_ID.match(route_id)
    return m.group(1) if m else route_id


def parse_feed(
    payload: bytes,
    *,
    route_names: Mapping[str, str],
    now: datetime,
    max_age: timedelta,
    store_raw: bool = True,
) -> list[VehiclePosition]:
    feed = gtfs_realtime_pb2.FeedMessage()
    try:
        feed.ParseFromString(payload)
    except DecodeError as exc:
        raise ProviderError("gtfs-rt response was not a valid FeedMessage") from exc

    out: list[VehiclePosition] = []
    skipped = stale = 0
    for entity in feed.entity:
        if not entity.HasField("vehicle"):
            continue
        v = entity.vehicle
        route_id = v.trip.route_id
        vehicle_id = v.vehicle.id or entity.id
        if not route_id or not vehicle_id or not v.HasField("position") or not v.timestamp:
            skipped += 1
            continue
        fixed_at = datetime.fromtimestamp(v.timestamp, tz=UTC)
        if now - fixed_at > max_age:
            stale += 1
            continue
        line = route_names.get(route_id) or short_name_from_route_id(route_id)
        raw = (
            {
                "route_id": route_id,
                "trip_id": v.trip.trip_id,
                "direction_id": v.trip.direction_id,
                "bearing": v.position.bearing,
            }
            if store_raw
            else {}
        )
        try:
            out.append(
                VehiclePosition(
                    vehicle_id=vehicle_id,
                    line_id=line,
                    recorded_at=fixed_at,
                    sent_at=fixed_at,
                    received_at=fixed_at,
                    coordinate=Coordinate(
                        latitude=v.position.latitude, longitude=v.position.longitude
                    ),
                    speed_kmh=max(v.position.speed, 0.0) * 3.6,
                    raw=raw,
                )
            )
        except InvariantViolation:
            skipped += 1
    if skipped or stale:
        log.info("gtfs_rt.parse.dropped", skipped=skipped, stale=stale, kept=len(out))
    return out


class GtfsRtVehicleClient:
    def __init__(
        self,
        *,
        url: str,
        http_client: httpx.AsyncClient,
        route_lookup: RouteLookup,
        max_age_seconds: int = 300,
        store_raw: bool = True,
    ) -> None:
        self._url = url
        self._http = http_client
        self._route_lookup = route_lookup
        self._max_age = timedelta(seconds=max_age_seconds)
        self._store_raw = store_raw
        self._routes: Mapping[str, str] = {}
        self._routes_loaded_at = 0.0

    async def _route_names(self) -> Mapping[str, str]:
        if not self._routes or time.monotonic() - self._routes_loaded_at > _ROUTE_CACHE_TTL_S:
            try:
                self._routes = await self._route_lookup()
                self._routes_loaded_at = time.monotonic()
            except Exception as exc:  # catalog unavailable: fall back to id parsing
                log.warning("gtfs_rt.route_lookup_failed", error=str(exc))
        return self._routes

    async def fetch(self, *, since: datetime, until: datetime) -> list[VehiclePosition]:  # noqa: ARG002
        # FULL_DATASET feed: ``since`` is irrelevant; staleness is judged
        # against ``until`` (the caller's clock).
        try:
            response = await self._http.get(self._url, timeout=_HTTP_TIMEOUT)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"gtfs-rt fetch failed: {exc}") from exc
        return parse_feed(
            response.content,
            route_names=await self._route_names(),
            now=until,
            max_age=self._max_age,
            store_raw=self._store_raw,
        )
