"""Scheduled-Lambda poller: failure isolation inside ``run_once`` and the
``handler`` -> ``_run`` wiring (settings, container, teardown)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest

from vambora.adapters.inbound.aws import poller_handler
from vambora.application.commands.compact_tracking_data import CompactResult
from vambora.application.commands.ingest_vehicle_positions import IngestResult
from vambora.shared.config import Settings
from vambora.shared.errors import ProviderError

pytestmark = pytest.mark.unit

ON_FIFTH_MINUTE = datetime(2026, 12, 19, 12, 5, tzinfo=UTC)


class _Closeable:
    def __init__(self) -> None:
        self.closed = False

    async def aclose(self) -> None:
        self.closed = True

    async def dispose(self) -> None:
        self.closed = True


class _FailingContainer:
    """Every stage fails (or has nothing to do); ``run_once`` must carry on."""

    def __init__(self, settings: Settings, *, compact_skipped: bool = False) -> None:
        self.settings = settings
        self.http_client = _Closeable()
        self.db = _Closeable()
        self.calls: list[str] = []
        self._compact_skipped = compact_skipped

    async def ingest(self) -> IngestResult:
        self.calls.append("ingest")
        raise ProviderError("feed down")

    async def evaluate_alerts(self) -> int:
        self.calls.append("evaluate")
        raise RuntimeError("db hiccup")

    async def compact_tracking_data(self) -> CompactResult:
        self.calls.append("compact")
        if self._compact_skipped:
            return CompactResult(rolled_up=0, purged=0, skipped=True)
        raise RuntimeError("lock timeout")


def _settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {"polls_per_invocation": 1, "log_level": "INFO"}
    base.update(kw)
    return Settings.model_construct(**base)


async def test_run_once_isolates_stage_failures() -> None:
    container = _FailingContainer(_settings(polls_per_invocation=0))  # clamped to 1
    await poller_handler.run_once(container, now=ON_FIFTH_MINUTE)  # type: ignore[arg-type]
    assert container.calls == ["ingest", "evaluate", "compact"]


async def test_run_once_skipped_compaction_is_quiet() -> None:
    container = _FailingContainer(_settings(), compact_skipped=True)
    await poller_handler.run_once(container, now=ON_FIFTH_MINUTE)  # type: ignore[arg-type]
    assert container.calls[-1] == "compact"


def test_handler_builds_container_runs_once_and_tears_down(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = _settings()
    container = _FailingContainer(settings)
    seen: dict[str, object] = {}

    def fake_build(s: Settings) -> _FailingContainer:
        seen["settings"] = s
        return container

    async def fake_run_once(c: object, *, now: datetime | None = None) -> None:
        seen["container"] = c
        seen["now"] = now

    monkeypatch.setattr(poller_handler, "load_settings", lambda: settings)
    monkeypatch.setattr(poller_handler, "build_container", fake_build)
    monkeypatch.setattr(poller_handler, "run_once", fake_run_once)

    assert poller_handler.handler({}, None) == {"status": "ok"}  # type: ignore[arg-type]

    assert seen == {"settings": settings, "container": container, "now": None}
    assert container.http_client.closed
    assert container.db.closed
