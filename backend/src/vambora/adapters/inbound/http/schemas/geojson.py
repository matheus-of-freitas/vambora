"""Typed GeoJSON response models (RFC 7946 subset), so the OpenAPI schema
and the generated web types describe the shape payload exactly."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from vambora.domain.shared.types import Coordinate


class LineStringGeometry(BaseModel):
    type: Literal["LineString"] = "LineString"
    # [longitude, latitude] pairs, GeoJSON order.
    coordinates: list[tuple[float, float]]


class LineStringFeature(BaseModel):
    type: Literal["Feature"] = "Feature"
    geometry: LineStringGeometry
    properties: dict[str, str]


class LineStringCollectionDTO(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[LineStringFeature]

    @classmethod
    def from_polylines(cls, polylines: list[list[Coordinate]]) -> LineStringCollectionDTO:
        return cls(
            features=[
                LineStringFeature(
                    geometry=LineStringGeometry(
                        coordinates=[(p.longitude, p.latitude) for p in pts]
                    ),
                    properties={},
                )
                for pts in polylines
            ]
        )
