"""Plain-value policies the use cases are configured with.

The composition root (adapters/inbound/http/dependencies.py) builds these from
``Settings``; the application layer never sees the config framework.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class EtaPolicy:
    """Tuning for the naive real-time ETA (plan.md decision #7)."""

    fresh_seconds: int = 180
    fallback_kmh: float = 15.0
    max_horizon_seconds: int = 3600
    max_snap_m: float = 150.0
