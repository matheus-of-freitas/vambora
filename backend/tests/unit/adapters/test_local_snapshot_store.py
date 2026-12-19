"""``LocalSnapshotStore`` round-trip on a temp directory."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest

from vambora.adapters.outbound.snapshots.local_store import LocalSnapshotStore

pytestmark = pytest.mark.unit

GENERATED = datetime(2026, 12, 19, 9, 0, tzinfo=timezone(timedelta(hours=-3)))


async def test_empty_store_has_no_latest_and_no_bundles(tmp_path: Path) -> None:
    store = LocalSnapshotStore(tmp_path / "missing")
    assert await store.latest() is None
    assert await store.read("v1") is None


async def test_save_then_latest_and_read_round_trip(tmp_path: Path) -> None:
    base = tmp_path / "nested" / "snapshots"  # created on first save
    store = LocalSnapshotStore(base)
    body = b"\x1f\x8b gzipped-ish bytes"

    manifest = await store.save(
        version="2026.12.19-abc", generated_at=GENERATED, body=body, route_count=2, stop_count=3
    )

    assert manifest.size_bytes == len(body)
    assert manifest.sha256 == hashlib.sha256(body).hexdigest()
    assert (base / "2026.12.19-abc.json.gz").read_bytes() == body
    on_disk = json.loads((base / "latest.json").read_text())
    assert on_disk["version"] == "2026.12.19-abc"

    latest = await store.latest()
    assert latest is not None
    assert latest == manifest
    assert latest.generated_at.tzinfo is UTC  # normalized on read

    assert await store.read("2026.12.19-abc") == body
    assert await store.read("other") is None


async def test_latest_points_at_newest_save(tmp_path: Path) -> None:
    store = LocalSnapshotStore(tmp_path)
    await store.save(version="v1", generated_at=GENERATED, body=b"1", route_count=1, stop_count=1)
    await store.save(version="v2", generated_at=GENERATED, body=b"22", route_count=1, stop_count=1)

    latest = await store.latest()
    assert latest is not None
    assert latest.version == "v2"
    assert await store.read("v1") == b"1"  # older bundles stay downloadable


@pytest.mark.parametrize("version", ["../latest", "a/b", "", "v1;rm", "..%2F"])
async def test_read_rejects_unsafe_versions(tmp_path: Path, version: str) -> None:
    (tmp_path / "secret.json.gz").write_bytes(b"x")
    assert await LocalSnapshotStore(tmp_path / "sub").read(version) is None
