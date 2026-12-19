"""Long-running inbound workers (``SppoPoller``, ``AlertEvaluator``): each
tick calls its use case, survives failures, then sleeps. We drive a few ticks
with a patched ``asyncio.sleep`` that stops the loop deterministically."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

import pytest

from vambora.adapters.inbound.workers.alert_evaluator import AlertEvaluator
from vambora.adapters.inbound.workers.sppo_poller import SppoPoller
from vambora.application.commands.ingest_vehicle_positions import IngestResult
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit


class _Stop(Exception):
    """Raised by the fake sleep to break out of ``run_forever``."""


def _sleep_n_times(n: int, slept: list[float]) -> Callable[[float], Awaitable[None]]:
    async def fake_sleep(seconds: float) -> None:
        slept.append(seconds)
        if len(slept) >= n:
            raise _Stop

    return fake_sleep


class _ScriptedIngest:
    """Ingest stand-in: returns/raises a scripted outcome per tick."""

    def __init__(self, outcomes: list[IngestResult | Exception]) -> None:
        self._outcomes = outcomes
        self.calls = 0

    async def __call__(self) -> IngestResult:
        outcome = self._outcomes[self.calls]
        self.calls += 1
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


class _ScriptedEvaluate:
    def __init__(self, outcomes: list[int | Exception]) -> None:
        self._outcomes = outcomes
        self.calls = 0

    async def __call__(self) -> int:
        outcome = self._outcomes[self.calls]
        self.calls += 1
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


async def test_poller_ticks_and_survives_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    slept: list[float] = []
    monkeypatch.setattr(asyncio, "sleep", _sleep_n_times(3, slept))
    ingest = _ScriptedIngest(
        [IngestResult(fetched=2, persisted=1), ProviderError("upstream 404"), RuntimeError("boom")]
    )
    poller = SppoPoller(ingest=ingest, interval_seconds=30)  # type: ignore[arg-type]

    with pytest.raises(_Stop):
        await poller.run_forever()

    assert ingest.calls == 3
    assert slept == [30, 30, 30]


async def test_evaluator_ticks_and_survives_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    slept: list[float] = []
    monkeypatch.setattr(asyncio, "sleep", _sleep_n_times(3, slept))
    evaluate = _ScriptedEvaluate([0, 2, RuntimeError("db down")])
    evaluator = AlertEvaluator(evaluate=evaluate, interval_seconds=15)  # type: ignore[arg-type]

    with pytest.raises(_Stop):
        await evaluator.run_forever()

    assert evaluate.calls == 3
    assert slept == [15, 15, 15]
