from __future__ import annotations

from pydantic import BaseModel

from vambora.domain.places import GeocodedPlace


class PlaceDTO(BaseModel):
    """An address-search result."""

    label: str
    detail: str
    latitude: float
    longitude: float

    @classmethod
    def from_domain(cls, p: GeocodedPlace) -> PlaceDTO:
        return cls(
            label=p.label,
            detail=p.detail,
            latitude=p.coordinate.latitude,
            longitude=p.coordinate.longitude,
        )
