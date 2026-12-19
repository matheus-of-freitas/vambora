"""The trivial outbound adapters satisfy their ports. The annotated
assignments are checked by mypy; the calls prove they run without I/O
(their only effect is a structured log line)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from vambora.adapters.outbound.event_bus.inproc import InProcEventBus
from vambora.adapters.outbound.notifications.logging_notifier import LoggingNotifier
from vambora.domain.alerts import AlertTrigger
from vambora.ports.outbound.event_bus import EventBus
from vambora.ports.outbound.notifier import Notifier

pytestmark = pytest.mark.unit


async def test_inproc_event_bus_is_an_event_bus() -> None:
    bus: EventBus = InProcEventBus()
    await bus.publish("vehicles", {"count": 3})


async def test_logging_notifier_is_a_notifier() -> None:
    notifier: Notifier = LoggingNotifier()
    await notifier.notify(
        AlertTrigger(
            rule_id="r1",
            device_id="dev",
            line_short_name="239",
            stop_id="UERJ_S",
            vehicle_id="B1",
            eta_minutes=4,
            triggered_at=datetime(2026, 12, 19, 12, 0, tzinfo=UTC),
        )
    )
