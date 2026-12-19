from __future__ import annotations

from dataclasses import dataclass, field

import pytest

from vambora.application.queries.search_places import SearchPlaces
from vambora.domain.places import GeocodedPlace, MapBounds
from vambora.domain.places.place import RIO_DE_JANEIRO
from vambora.domain.shared.errors import InvariantViolation
from vambora.domain.shared.types import Coordinate

pytestmark = pytest.mark.unit

INSIDE = GeocodedPlace(
    label="Rua Haddock Lobo", detail="Estácio", coordinate=Coordinate(-22.9133, -43.2050)
)
OUTSIDE = GeocodedPlace(
    label="Avenida Paulista", detail="São Paulo", coordinate=Coordinate(-23.56, -46.65)
)


@dataclass
class _FakeGeocoder:
    results: list[GeocodedPlace]
    calls: list[tuple[str, MapBounds, int]] = field(default_factory=list)

    async def search(self, query: str, *, within: MapBounds, limit: int) -> list[GeocodedPlace]:
        self.calls.append((query, within, limit))
        return self.results


async def test_short_queries_never_reach_the_geocoder() -> None:
    geocoder = _FakeGeocoder([INSIDE])
    assert await SearchPlaces(geocoder=geocoder)("  ab ") == []
    assert geocoder.calls == []


async def test_normalizes_whitespace_and_caps_length() -> None:
    geocoder = _FakeGeocoder([INSIDE])
    await SearchPlaces(geocoder=geocoder)("  Rua   Haddock\tLobo  ", limit=3)
    await SearchPlaces(geocoder=geocoder)("x" * 500)
    assert geocoder.calls[0] == ("Rua Haddock Lobo", RIO_DE_JANEIRO, 3)
    assert len(geocoder.calls[1][0]) == 200


async def test_drops_results_outside_the_service_area_and_limits() -> None:
    geocoder = _FakeGeocoder([OUTSIDE, INSIDE, INSIDE])
    result = await SearchPlaces(geocoder=geocoder)("rua haddock lobo", limit=1)
    assert result == [INSIDE]


async def test_collapses_street_segments_that_look_identical() -> None:
    segment_2 = GeocodedPlace(
        label="rua haddock lobo", detail="ESTÁCIO", coordinate=Coordinate(-22.9140, -43.2060)
    )
    other_hood = GeocodedPlace(
        label="Rua Haddock Lobo", detail="Tijuca", coordinate=Coordinate(-22.9246, -43.2326)
    )
    geocoder = _FakeGeocoder([INSIDE, segment_2, other_hood])
    result = await SearchPlaces(geocoder=geocoder)("rua haddock lobo")
    assert result == [INSIDE, other_hood]


def test_place_requires_a_label() -> None:
    with pytest.raises(InvariantViolation):
        GeocodedPlace(label=" ", detail="", coordinate=Coordinate(-22.9, -43.2))
