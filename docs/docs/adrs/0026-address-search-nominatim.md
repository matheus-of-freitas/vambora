---
title: "ADR-0026: Address search through a backend geocoder port (Nominatim)"
---

# ADR-0026: Address search through a backend geocoder port, backed by OSM Nominatim

- Status: Accepted
- Date: 2026-12-19
- Deciders: project maintainer

## Context

The commute board's places (*Casa*, *UERJ*) could only be set by tapping a
map. Finding the exact door that way is error-prone, so the rider asked to be
able to type the address. Turning text into coordinates needs a geocoder;
there is no address data in the local stack.

Constraints:

- **Privacy.** The home location must stay on the device. A typed address
  necessarily leaves the machine when it is looked up, but it should go to as
  few parties as possible and never be stored or logged by Vambora.
- **No accounts or keys** for a single-user local setup.
- **Swappable**: a self-hosted geocoder should be a config change, not a rewrite.

## Decision

- A new outbound port `Geocoder.search(query, within, limit)` (`ports/outbound/geocoder.py`),
  a `places` domain context (`GeocodedPlace`, `MapBounds`), an application
  query `SearchPlaces`, and `GET /places/search?q=&limit=`.
- The adapter `NominatimGeocoder` calls the public OpenStreetMap Nominatim
  (`GEOCODER_URL`, default `https://nominatim.openstreetmap.org`) and follows its
  [usage policy](https://operations.osmfoundation.org/policies/nominatim/):
  ≤ 1 request/s (serialized), identifying `User-Agent` (`GEOCODER_USER_AGENT`,
  generic, no personal contact), results cached (256 entries, 24 h), and
  **search on submit only** (no autocomplete) in the web UI.
- The browser calls **the Vambora API**, not Nominatim: the phone's IP and
  browser fingerprint don't reach a third party, the policy is enforced in one
  place, and the provider can change without touching the web.
- Results are limited to the Rio de Janeiro municipality (`viewbox` + `bounded=1`
  upstream, and filtered again in `SearchPlaces`); identical-looking street
  segments are collapsed.
- The query text is **never logged**; only the result count is.
- The chosen coordinates are still stored only in the browser's `localStorage`.

## Consequences

**Positive**

- Typing the address is faster and more precise than panning; the pin can
  still be dragged to the exact door before saving.
- Hexagonal boundaries hold (import-linter: `domain.places` is an independent
  context; the core stays framework-free).
- Pointing `GEOCODER_URL` at a self-hosted Nominatim keeps searches entirely local.

**Negative**

- With the default, the typed address is sent to the OSM Foundation's server
  (from the Mac's IP). The UI says so next to the search box.
- Public Nominatim can rate-limit or be down: the endpoint then returns 503 and
  the UI falls back to "marque no mapa".
- Brazilian house-number coverage in OSM is uneven; often only the street is
  found, hence the drag-to-adjust step.

## Alternatives Considered

- **Call Nominatim from the browser** — no backend code, but exposes the phone
  to a third party, can't enforce the 1 req/s policy across tabs, and ties the
  web to one provider.
- **Photon / commercial geocoders (Google, Mapbox, MapTiler)** — better
  autocomplete, but API keys, quotas and terms; overkill for one rider.
- **Self-hosted Nominatim now** — fully private, but a multi-GB import for one
  address. Kept as the upgrade path (same API).
- **GTFS stop-name search only** — no third party, but riders know their
  address, not the nearest stop's code name.
