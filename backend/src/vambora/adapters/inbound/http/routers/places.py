from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from vambora.adapters.inbound.http.dependencies import Container, container
from vambora.adapters.inbound.http.schemas.place import PlaceDTO

router = APIRouter(prefix="/places", tags=["places"])


@router.get("/search", response_model=list[PlaceDTO])
async def search_places(
    q: str = Query(..., min_length=1, max_length=200, description="Typed address"),
    limit: int = Query(default=5, ge=1, le=10),
    c: Container = Depends(container),
) -> list[PlaceDTO]:
    """Find an address in Rio de Janeiro (OpenStreetMap Nominatim).

    Call only on an explicit search, not per keystroke. Fewer than 3
    characters returns ``[]``; 503 when the geocoder is unreachable.
    """
    places = await c.search_places(q, limit=limit)
    return [PlaceDTO.from_domain(p) for p in places]
