"""In-memory test doubles that satisfy the outbound ports *structurally* (no
``# type: ignore`` at call sites). Methods a test doesn't care about raise, so
an unexpected call fails loudly instead of returning a plausible default."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from vambora.domain.alerts import AlertRule
from vambora.domain.catalog import DirectLineOption, Route, ScheduledArrival, Stop
from vambora.domain.routing import Itinerary
from vambora.domain.shared.types import Coordinate
from vambora.domain.tracking import HourlyLineStat, VehiclePosition
from vambora.ports.outbound.gtfs_provider import GtfsBundle


@dataclass(frozen=True, slots=True)
class ArrivalsQuery:
    stop_id: str
    the_date: date
    from_seconds: int
    limit: int


@dataclass
class FakeCatalog:
    """``CatalogRepository`` backed by plain lists."""

    routes: list[Route] = field(default_factory=list)
    stops: list[Stop] = field(default_factory=list)
    arrivals: list[ScheduledArrival] = field(default_factory=list)
    arrival_queries: list[ArrivalsQuery] = field(default_factory=list)

    async def replace_all(self, bundle: GtfsBundle) -> None:
        self.routes = list(bundle.routes)
        self.stops = list(bundle.stops)

    async def stops_within(self, *, center: Coordinate, radius_m: int, limit: int) -> list[Stop]:
        raise NotImplementedError

    async def list_routes(self, *, agency_id: str | None, limit: int) -> list[Route]:
        return [r for r in self.routes if agency_id is None or r.agency_id == agency_id][:limit]

    async def find_routes_by_short_name(self, short_name: str) -> list[Route]:
        return [r for r in self.routes if r.short_name == short_name]

    async def find_stop_by_id(self, stop_id: str) -> Stop | None:
        return next((s for s in self.stops if s.stop_id == stop_id), None)

    async def arrivals_at_stop(
        self, *, stop_id: str, the_date: date, from_seconds: int, limit: int
    ) -> list[ScheduledArrival]:
        self.arrival_queries.append(ArrivalsQuery(stop_id, the_date, from_seconds, limit))
        return self.arrivals[:limit]

    async def direct_line_candidates(
        self, *, origin: Coordinate, destination: Coordinate, radius_m: int
    ) -> list[DirectLineOption]:
        raise NotImplementedError

    async def shapes_for_line(self, short_name: str) -> list[list[Coordinate]]:
        raise NotImplementedError

    async def all_stops(self, *, limit: int) -> list[Stop]:
        raise NotImplementedError

    async def all_line_shapes(self) -> dict[str, list[list[Coordinate]]]:
        raise NotImplementedError

    async def line_headways(self) -> dict[str, int]:
        raise NotImplementedError

    async def latest_feed_version(self) -> str | None:
        raise NotImplementedError

    async def stop_line_index(self) -> dict[str, list[str]]:
        raise NotImplementedError


@dataclass
class FakeVehicles:
    """``VehiclePositionRepository`` returning a canned live set."""

    live: list[VehiclePosition] = field(default_factory=list)
    live_queries: list[tuple[str | None, int, int]] = field(default_factory=list)

    async def upsert_many(self, positions: list[VehiclePosition]) -> int:
        raise NotImplementedError

    async def latest_per_vehicle(
        self, *, line_id: str | None, fresh_seconds: int, limit: int
    ) -> list[VehiclePosition]:
        self.live_queries.append((line_id, fresh_seconds, limit))
        return [v for v in self.live if line_id is None or v.line_id == line_id]

    async def history_for(self, vehicle_id: str, *, limit: int) -> list[VehiclePosition]:
        raise NotImplementedError

    async def hourly_stats_for_line(self, *, line_id: str, hours: int) -> list[HourlyLineStat]:
        raise NotImplementedError

    async def refresh_hourly_rollup(self, *, hours: int) -> int:
        raise NotImplementedError

    async def purge_raw_before(self, *, cutoff: datetime) -> int:
        raise NotImplementedError


@dataclass
class FakeAlertRules:
    """``AlertRuleRepository`` keeping rules in a dict."""

    rules: dict[str, AlertRule] = field(default_factory=dict)

    async def add(
        self,
        *,
        device_id: str,
        line_short_name: str,
        stop_id: str,
        threshold_minutes: int,
    ) -> AlertRule:
        rule = AlertRule(
            id=f"r{len(self.rules) + 1}",
            device_id=device_id,
            line_short_name=line_short_name,
            stop_id=stop_id,
            threshold_minutes=threshold_minutes,
            created_at=datetime(2026, 12, 19, tzinfo=UTC),
            last_triggered_at=None,
        )
        self.rules[rule.id] = rule
        return rule

    async def delete(self, rule_id: str) -> bool:
        return self.rules.pop(rule_id, None) is not None

    async def list_for_device(self, device_id: str) -> list[AlertRule]:
        return [r for r in self.rules.values() if r.device_id == device_id]

    async def all_rules(self) -> list[AlertRule]:
        return list(self.rules.values())

    async def mark_triggered(self, rule_id: str, at: datetime) -> None:
        raise NotImplementedError


@dataclass(frozen=True, slots=True)
class PlanCall:
    origin: Coordinate
    destination: Coordinate
    depart_at: datetime
    max_itineraries: int


@dataclass
class FakeRoutingEngine:
    """``RoutingEngine`` that records its calls."""

    result: list[Itinerary] = field(default_factory=list)
    calls: list[PlanCall] = field(default_factory=list)

    async def plan_trip(
        self,
        *,
        origin: Coordinate,
        destination: Coordinate,
        depart_at: datetime,
        max_itineraries: int = 3,
    ) -> list[Itinerary]:
        self.calls.append(PlanCall(origin, destination, depart_at, max_itineraries))
        return self.result
