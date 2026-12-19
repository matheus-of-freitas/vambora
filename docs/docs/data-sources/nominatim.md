---
sidebar_position: 3
title: Nominatim (address search)
---

# OpenStreetMap Nominatim — address search

Used only by the commute board's place editor to turn a typed address into a
pin. Decision: [ADR-0026](../adrs/0026-address-search-nominatim.md).

## Endpoint

```
GET {GEOCODER_URL}/search?q=…&format=jsonv2&addressdetails=1&limit=5
    &countrycodes=br&viewbox=-43.8,-22.74,-43.09,-23.09&bounded=1
```

| Setting | Default | Notes |
|---|---|---|
| `GEOCODER_URL` | `https://nominatim.openstreetmap.org` | Any Nominatim-compatible server (self-hosted works unchanged). |
| `GEOCODER_USER_AGENT` | `vambora/0.1 (self-hosted commute app)` | Required by the usage policy. Keep it generic: no personal e-mail. |

`viewbox` is `left,top,right,bottom` (west, north, east, south). `bounded=1` restricts
results to the box (the Rio de Janeiro municipality, `RIO_DE_JANEIRO` in
`domain/places/place.py`).

## Usage policy, as implemented

From the [OSMF Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/):

| Rule | How Vambora complies |
|---|---|
| Max 1 request per second | `NominatimGeocoder` serializes calls behind a lock and sleeps to keep ≥ 1 s between them. |
| Identify the application | `User-Agent` from `GEOCODER_USER_AGENT`. |
| Cache results | In-process LRU, 256 queries, 24 h TTL (case-insensitive key). |
| No autocomplete / search-as-you-type | The web searches only when *Buscar* (or Enter) is pressed. |
| Attribution | The map already shows "© OpenStreetMap contributors". |

## Mapping

| Nominatim (`jsonv2`, `addressdetails=1`) | `PlaceDTO` |
|---|---|
| `name` when it differs from the road (a POI), else `road, house_number`, else the first part of `display_name` | `label` |
| the street line (for POIs), `suburb` (or `neighbourhood`), `city` (or `town`), joined by " · " | `detail` |
| `lat`, `lon` (strings) | `latitude`, `longitude` |

Rows with missing/invalid coordinates or an empty label are skipped. In
`SearchPlaces`, results outside the service area are dropped and rows with the
same `(label, detail)` (OSM splits streets into segments) are collapsed,
keeping the best-ranked.

## Errors

| Upstream | API |
|---|---|
| HTTP error (e.g. 429), timeout, connection error, non-JSON | `ProviderError` → **503** `{"detail": "upstream unavailable: …"}` |
| `q` shorter than 3 characters (after trimming) | `200 []`, Nominatim not called |
| `q` empty or > 200 chars, `limit` outside 1–10 | 422 |

## Privacy

- The query text is **not logged** by Vambora (only `nominatim.search results=N`).
- The request comes from the Mac running the backend, not from the phone.
- The chosen coordinates are stored only in the browser (`localStorage`).
- For zero third-party exposure, run your own Nominatim and set `GEOCODER_URL`.
