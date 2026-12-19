"""Local entrypoint: ``main._run`` wires settings -> container -> app and runs
the API server alongside the poller and alert-evaluator tasks. Uvicorn and the
workers are replaced with fakes, so nothing binds a port or polls a feed."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

import pytest
import uvicorn

from vambora import main
from vambora.shared.config import Settings

pytestmark = pytest.mark.unit


class _Closeable:
    def __init__(self) -> None:
        self.closed = False

    async def aclose(self) -> None:
        self.closed = True

    async def dispose(self) -> None:
        self.closed = True


class _Container:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.http_client = _Closeable()
        self.db = _Closeable()

    async def ingest(self) -> None: ...

    async def evaluate_alerts(self) -> int:
        return 0


class _ForeverWorker:
    started = 0
    cancelled = 0

    def __init__(self, **_: Any) -> None: ...

    async def run_forever(self) -> None:
        type(self).started += 1
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            type(self).cancelled += 1
            raise


def _install(monkeypatch: pytest.MonkeyPatch, serve: Callable[[], Awaitable[None]]) -> _Container:
    settings = Settings.model_construct(
        log_level="INFO",
        http_host="127.0.0.1",
        http_port=0,
        sppo_poll_interval_seconds=30,
        alert_eval_interval_seconds=30,
        environment="local",
        cors_allow_origins="",
    )
    container = _Container(settings)

    class _Server:
        """Stands in for ``uvicorn.Server``; ``serve`` runs the scripted body."""

        def __init__(self, config: Any) -> None:
            self.config = config

        async def serve(self) -> None:
            await serve()

    _ForeverWorker.started = _ForeverWorker.cancelled = 0
    monkeypatch.setattr(main, "load_settings", lambda: settings)
    monkeypatch.setattr(main, "build_container", lambda _s: container)
    monkeypatch.setattr(main, "SppoPoller", _ForeverWorker)
    monkeypatch.setattr(main, "AlertEvaluator", _ForeverWorker)
    monkeypatch.setattr(uvicorn, "Server", _Server)
    return container


async def test_server_exit_cancels_workers_and_tears_down(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def serve() -> None:
        await asyncio.sleep(0)
        raise RuntimeError("port in use")

    container = _install(monkeypatch, serve)

    with pytest.raises(RuntimeError, match="port in use"):
        await main._run()
    await asyncio.sleep(0)  # let cancellations land

    assert _ForeverWorker.started == 2
    assert _ForeverWorker.cancelled == 2
    assert container.http_client.closed
    assert container.db.closed


def test_main_swallows_keyboard_interrupt(monkeypatch: pytest.MonkeyPatch) -> None:
    def interrupted(coro: Any) -> None:
        coro.close()
        raise KeyboardInterrupt

    monkeypatch.setattr(asyncio, "run", interrupted)
    main.main()  # must not raise
