from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from vambora.adapters.inbound.http.dependencies import Container, container
from vambora.adapters.inbound.http.schemas.catalog import DirectLineDTO
from vambora.adapters.inbound.http.schemas.routing import ItineraryDTO, PlanTripRequest
from vambora.domain.shared.types import Coordinate

router = APIRouter(prefix="/trips", tags=["trips"])


@router.post("/plan", response_model=list[ItineraryDTO])
async def plan_trip(
    body: PlanTripRequest,
    c: Container = Depends(container),
) -> list[ItineraryDTO]:
    # Trip planning needs OpenTripPlanner, which isn't part of the serverless
    # deployment. Return a clear 503 rather than failing against an
    # unreachable OTP. See plan.md decision #15.
    if not c.settings.routing_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="trip planning is temporarily unavailable",
        )
    itineraries = await c.plan_trip(
        origin=Coordinate(latitude=body.origin.lat, longitude=body.origin.lon),
        destination=Coordinate(latitude=body.destination.lat, longitude=body.destination.lon),
        depart_at=body.depart_at,
        max_itineraries=body.max_itineraries,
    )
    tight = c.settings.routing_tight_transfer_seconds
    return [ItineraryDTO.from_domain(it, tight_below_seconds=tight) for it in itineraries]


@router.get("/direct", response_model=list[DirectLineDTO])
async def direct_lines(
    from_lat: float = Query(..., ge=-90, le=90),
    from_lon: float = Query(..., ge=-180, le=180),
    to_lat: float = Query(..., ge=-90, le=90),
    to_lon: float = Query(..., ge=-180, le=180),
    radius_m: int = Query(default=400, ge=50, le=1500),
    limit: int = Query(default=20, ge=1, le=100),
    c: Container = Depends(container),
) -> list[DirectLineDTO]:
    """Bus lines that go from one place to the other without a transfer.

    Uses only the static GTFS catalog, so it works without OpenTripPlanner.
    One option per line and direction, fastest walk + ride first.
    """
    options = await c.find_direct_lines(
        origin=Coordinate(latitude=from_lat, longitude=from_lon),
        destination=Coordinate(latitude=to_lat, longitude=to_lon),
        radius_m=radius_m,
        limit=limit,
    )
    return [DirectLineDTO.from_domain(o) for o in options]
