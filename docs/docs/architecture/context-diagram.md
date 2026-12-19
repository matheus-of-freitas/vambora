---
sidebar_position: 2
---

# C4 — System context

Who uses Vambora and which outside systems it depends on. Drawn as a Mermaid
flowchart in C4 style (people, the system, external systems).

```mermaid
flowchart TB
    rider(["Rider<br/><small>Public-transit user in Rio, on a phone or laptop browser</small>"])

    vambora["<b>Vambora</b><br/><small>Live bus tracking, ETAs, commute board,<br/>trip planning and stop alerts</small>"]

    gtfsrt[["SMTR GTFS-Realtime<br/><small>Live bus positions (protobuf)</small>"]]
    mdb[["Mobility Database<br/><small>Mirror of the official SMTR static GTFS</small>"]]
    tiles[["Map tiles<br/><small>Carto raster (dev) / MapTiler style</small>"]]
    nominatim[["OSM Nominatim<br/><small>Address search (geocoding)</small>"]]
    osm[["OpenStreetMap extract<br/><small>Street graph for OTP (build time)</small>"]]
    sppo[["SPPO JSON API<br/><small>Legacy, shut down Nov 2026</small>"]]

    rider -- "Uses the PWA over HTTPS<br/>(Tailscale serve)" --> vambora
    vambora -- "Polls every 30 s (HTTPS)" --> gtfsrt
    vambora -- "Imports on demand (HTTPS, zip)" --> mdb
    vambora -- "Address search on submit<br/>(≤ 1 req/s, cached)" --> nominatim
    rider -. "Browser fetches tiles" .-> tiles
    vambora -. "Read once to build the routing graph" .-> osm
    vambora -. "Only with VEHICLE_FEED=sppo (404 today)" .-> sppo

    classDef person fill:#08427b,color:#fff,stroke:#052e56
    classDef system fill:#1168bd,color:#fff,stroke:#0b4884
    classDef ext fill:#666,color:#fff,stroke:#444
    classDef legacy fill:#999,color:#fff,stroke:#777,stroke-dasharray: 4 3
    class rider person
    class vambora system
    class gtfsrt,mdb,tiles,osm,nominatim ext
    class sppo legacy
```

## Notes

- **One user, one machine.** Vambora currently runs entirely on a developer
  laptop and is used from a phone over Tailscale — see
  [Local + Tailscale runbook](../development/local-tailscale.md) and
  [ADR-0023](../adrs/0023-local-first-tailscale.md). There is no public
  deployment.
- **Live data** comes from SMTR's GTFS-Realtime vehicle-positions feed
  ([GTFS-Realtime](../data-sources/gtfs-realtime.md)). The legacy SPPO API is
  kept as an adapter only for history ([SPPO](../data-sources/sppo.md)).
- **Address search** goes through the API to OSM Nominatim, never from the
  browser directly ([Nominatim](../data-sources/nominatim.md),
  [ADR-0026](../adrs/0026-address-search-nominatim.md)).
- **Static data** (lines, stops, trips, stop times, shapes) comes from the
  Mobility Database mirror of the SMTR feed ([Static GTFS](../data-sources/gtfs-static.md)).
- **Push delivery** (FCM) is not wired: alert triggers are logged by a stub
  notifier. Android is planned but does not exist yet.
