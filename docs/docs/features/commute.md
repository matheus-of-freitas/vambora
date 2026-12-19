---
sidebar_position: 1
title: Commute board
---

# Commute board (`/commute`)

A single screen for a fixed daily trip: **Casa ↔ UERJ**. It lists the bus
lines that connect the two places **without a transfer** and shows the next
buses at the boarding stop, live when possible.

## What the rider sees

1. **Two saved places.** *Casa* (home) and *UERJ* (preset to the Maracanã
   campus, editable). Each is set by **typing the address** (*Buscar*, then
   pick a result: the map flies there and drops the pin) and/or by tapping or
   dragging the pin. Places are stored **only in the browser's `localStorage`**
   (key `vambora:places:v1`). The home location leaves the device only as query
   coordinates to the Vambora API; a typed address goes to the API once, which
   looks it up in OSM Nominatim ([Address search](#backend-get-placessearch)).
2. **Two tabs.** *Ida* (Casa → UERJ) and *Volta* (UERJ → Casa). The default
   tab follows the clock in BRT: before 12:00 → Ida, from 12:00 → Volta.
3. **One card per line and direction**, up to 6 (with "show more"):
   - line number, colour, headsign, favourite toggle;
   - **Ao vivo** badge with up to 3 live ETAs (`/stops/{id}/predictions`,
     filtered to this line), or else **Programado** with up to 3 scheduled
     departures (`/stops/{id}/arrivals`), or "no buses expected";
   - board stop + walk distance, alight stop + walk distance, ride minutes.
4. **Favourite lines are pinned first**, then the rest by door-to-door time.
   Favourites are the same on-device favourites used elsewhere in the app.

Sequence diagram of the requests: [Data flow → Commute board](../architecture/data-flow.md#2-commute-board-request).

## Backend: `GET /places/search`

```
GET /places/search?q=rua%20haddock%20lobo%2010&limit=5
```

| Param | Default | Range | Meaning |
|---|---|---|---|
| `q` | required | 1–200 chars | Typed address; fewer than 3 non-blank chars → `[]` without a lookup |
| `limit` | `5` | 1–10 | Max results |

Response: `PlaceDTO[]` — `label` (street + number, or a place name), `detail`
(street for named places, neighbourhood, city), `latitude`, `longitude`.
Only results inside the Rio de Janeiro municipality; look-alike street segments
collapsed. 503 when the geocoder is unreachable or rate-limits.
Provider details and usage policy: [Nominatim](../data-sources/nominatim.md);
decision: [ADR-0026](../adrs/0026-address-search-nominatim.md).

```mermaid
sequenceDiagram
    autonumber
    actor Rider
    participant Ed as Place editor (web)
    participant API as FastAPI /places/search
    participant SP as SearchPlaces
    participant NG as NominatimGeocoder
    participant OSM as OSM Nominatim

    Rider->>Ed: types address, presses Buscar (no autocomplete)
    Ed->>API: GET /places/search?q=…
    API->>SP: __call__(q, limit)
    SP->>SP: trim; < 3 chars → []
    SP->>NG: search(q, within=Rio, limit)
    alt cached (24 h)
        NG-->>SP: cached places
    else
        NG->>NG: wait so calls are ≥ 1 s apart
        NG->>OSM: GET /search?…&viewbox=Rio&bounded=1
        OSM-->>NG: jsonv2 rows
        NG->>NG: parse, cache
        NG-->>SP: places
    end
    SP->>SP: drop outside Rio, collapse duplicates
    SP-->>API: places
    API-->>Ed: PlaceDTO[]
    Rider->>Ed: picks a result
    Ed->>Ed: pin + fly map there (zoom 17)<br/>"Confira o pino…"
    Rider->>Ed: drags pin if needed, Salvar
    Ed->>Ed: localStorage (coordinates only)
```

| Layer | File |
|---|---|
| Web | `features/commute/address-search.tsx`, `place-editor.tsx`, `shared/api/places.ts`, `PlacePickerMap` `focus` prop |
| Inbound adapter | `adapters/inbound/http/routers/places.py`, `schemas/place.py` |
| Application query | `application/queries/search_places.py` (`SearchPlaces`) |
| Port | `ports/outbound/geocoder.py` (`Geocoder`) |
| Outbound adapter | `adapters/outbound/geocoding/nominatim.py` (`NominatimGeocoder`) |
| Domain | `domain/places/place.py` (`GeocodedPlace`, `MapBounds`, `RIO_DE_JANEIRO`) |

## Backend: `GET /trips/direct`

```
GET /trips/direct?from_lat=-22.91&from_lon=-43.23&to_lat=-22.91&to_lon=-43.24&radius_m=400&limit=20
```

| Param | Default | Range | Meaning |
|---|---|---|---|
| `from_lat`, `from_lon` | required | valid lat/lon | Origin |
| `to_lat`, `to_lon` | required | valid lat/lon | Destination |
| `radius_m` | `400` | 50–1500 | Max straight-line walk to a stop, at each end |
| `limit` | `20` | 1–100 | Max options returned |

Response: `DirectLineDTO[]` — `route_id`, `short_name`, `long_name`, `color`,
`text_color`, `direction_id`, `headsign`, `board_stop`, `alight_stop`
(`StopDTO`), `walk_to_board_m`, `walk_from_alight_m`, `ride_stops`,
`ride_seconds`, `door_to_door_seconds`.

Code path (hexagonal):

| Layer | File |
|---|---|
| Inbound adapter | `adapters/inbound/http/routers/trips.py` (`direct_lines`) |
| Application query | `application/queries/find_direct_lines.py` (`FindDirectLines`, `best_per_line`) |
| Port | `ports/outbound/repositories.py` (`CatalogRepository.direct_line_candidates`) |
| Outbound adapter | `adapters/outbound/persistence/repositories/catalog.py` (SQL) |
| Domain | `domain/catalog/direct_line.py` (`DirectLineOption`, `WALK_SPEED_MPS = 1.2`) |

### Algorithm

```mermaid
flowchart TD
    A["origin, destination, radius_m"] --> B["near_origin: stops with ST_DWithin(origin, radius)<br/>+ walk_m = ST_Distance"]
    A --> C["near_destination: stops with ST_DWithin(destination, radius)<br/>+ walk_m = ST_Distance"]
    B --> D["boards: gtfs_stop_times at those stops"]
    C --> E["alights: gtfs_stop_times at those stops"]
    D --> F{"self-join on trip_id<br/>board.stop_sequence before alight.stop_sequence"}
    E --> F
    F --> G["join gtfs_trips: route_id, direction_id, headsign"]
    G --> H["DISTINCT ON (route, direction, board stop, alight stop)<br/>keep the trip with the shortest scheduled ride"]
    H --> I["Python: DirectLineOption per row<br/>(invariants: ride_stops ≥ 1, walks ≥ 0)"]
    I --> J["best_per_line: one option per (route_id, direction_id)<br/>rank = (door_to_door_s, walk_to_board_m, short_name)"]
    J --> K["sort ascending, take limit"]
```

Where:

- `walk_seconds = (walk_to_board_m + walk_from_alight_m) / 1.2 m/s`
- `ride_seconds = alight.arrival_seconds − board.departure_seconds` (scheduled)
- `door_to_door_seconds = walk_seconds + ride_seconds` (**excludes waiting**)

The heavy part (spatial filter + stop-times self-join) runs in PostGIS; the
ranking rule lives in the application layer, where it is unit-tested without a
database. The SQL is covered by an integration test against a real
Postgres+PostGIS container (`tests/integration/test_direct_lines.py`).

### Limits (by design)

- **No transfers.** If no single line connects the two places within the
  radius, the board is empty. Use the planner (`/planner`, needs
  OpenTripPlanner) for multi-leg trips.
- **400 m straight-line radius.** Distances are geodesic, not walking-network
  distances; a stop across a highway or a closed campus gate counts as close.
- **Scheduled ride times.** Ride duration comes from GTFS `stop_times`, not
  from live traffic. Frequency-based trips use their template times.
- **Ranking ignores waiting time.** A fast line that comes once an hour can
  rank above a slightly slower line that comes every 5 minutes. The live/
  scheduled departures on each card are what reveal the wait.
- **Catalog required.** With an empty catalog (`/admin/catalog/import` not run)
  the endpoint returns `[]`.
- **Two places only.** Casa and UERJ are hard-coded keys; more places would be a
  small change in `web/src/features/commute/places.ts`.

Why this instead of OpenTripPlanner: [ADR-0025](../adrs/0025-direct-lines-query.md).

## Web code

All in `web/src/features/commute/` (route file: `app/commute/page.tsx`):

| File | Role |
|---|---|
| `commute-board.tsx` | Page component: places, tabs, list |
| `place-editor.tsx` | Map pin picker for Casa / UERJ |
| `line-option-card.tsx` | One line: live/scheduled departures, stops, walk |
| `logic.ts` | Pure helpers: `defaultDirection`, `sortOptions`, `fmtDeparture` |
| `places.ts` | `localStorage` load/save with type guards |
| `use-direct-lines.ts` | TanStack Query hook over the typed `/trips/direct` client (1 h stale time) |

## Testing

- Backend unit: `best_per_line` ranking (`tests/unit/application/test_find_direct_lines.py`).
- Backend integration: the SQL against seeded GTFS in a testcontainers database.
- Web unit (`tests/unit/commute.test.ts`): `defaultDirection`, `sortOptions`,
  `fmtDeparture`, places storage, `fetchDirectLines` query string.
- Web e2e (`tests/e2e/commute.spec.ts`, Playwright, needs the backend): first
  visit asks for home on the map; with places set, line cards and next buses render.
