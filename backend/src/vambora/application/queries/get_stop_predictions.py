"""Naive real-time ETAs at a stop (plan.md decision #7).

Unlike scheduled arrivals this needs no ``GTFS_DATE_OVERRIDE``: it reads the
*live* SPPO feed, so it works against real wall-clock time. An empty result
just means no live vehicle is currently approaching the stop on a known shape.
"""

from __future__ import annotations

from vambora.application.policies import EtaPolicy
from vambora.domain.predictions import ArrivalPrediction
from vambora.ports.outbound.prediction_repository import PredictionRepository


class GetStopPredictions:
    def __init__(self, *, repository: PredictionRepository, eta: EtaPolicy) -> None:
        self._repository = repository
        self._eta = eta

    async def __call__(self, stop_id: str, *, limit: int = 10) -> list[ArrivalPrediction]:
        return await self._repository.predict_stop_arrivals(
            stop_id=stop_id,
            fresh_seconds=self._eta.fresh_seconds,
            fallback_kmh=self._eta.fallback_kmh,
            max_horizon_seconds=self._eta.max_horizon_seconds,
            max_snap_m=self._eta.max_snap_m,
            limit=limit,
        )
