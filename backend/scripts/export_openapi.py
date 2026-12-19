"""Print the API's OpenAPI schema as JSON, without a running server or DB.

Used by CI to check that the web's generated types (web/src/shared/api/
schema.d.ts) match the backend contract.
"""

from __future__ import annotations

import json
import os
import sys

# Settings require these; nothing connects at import/app-build time.
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://u:p@localhost:5432/x")
os.environ.setdefault("GTFS_URL", "https://example.invalid/gtfs.zip")

from vambora.adapters.inbound.http.app import create_app
from vambora.shared.config import load_settings

json.dump(create_app(load_settings()).openapi(), sys.stdout, indent=2)
