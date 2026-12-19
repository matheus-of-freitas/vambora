"use client";

import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

import { ROUTE_COLORS } from "./route-colors";
import { DEV_BASEMAP_STYLE } from "./style";

interface Props {
  /** Current pin, or null to start without one. */
  value: { lat: number; lon: number } | null;
  /** Where to center when there is no pin yet. */
  fallbackCenter: { lat: number; lon: number };
  onPick: (lat: number, lon: number) => void;
  /** Fly here (street zoom) whenever this object changes, e.g. after an address search. */
  focus?: { lat: number; lon: number } | null;
  className?: string;
}

/** Tap (or drag the pin) to choose a location; `focus` recenters it (address search). */
export const PlacePickerMap = ({ value, fallbackCenter, onPick, focus, className }: Props) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const initial = useRef(value ?? fallbackCenter);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const styleOverride = process.env.NEXT_PUBLIC_MAP_STYLE;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleOverride && styleOverride !== "" ? styleOverride : DEV_BASEMAP_STYLE,
      center: [initial.current.lon, initial.current.lat],
      zoom: 15,
      attributionControl: { compact: true },
    });
    map.on("click", (e) => onPickRef.current(e.lngLat.lat, e.lngLat.lng));
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const marker = new maplibregl.Marker({ color: ROUTE_COLORS.bus, draggable: true })
        .setLngLat([value.lon, value.lat])
        .addTo(map);
      marker.on("dragend", () => {
        const p = marker.getLngLat();
        onPickRef.current(p.lat, p.lng);
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLngLat([value.lon, value.lat]);
    }
  }, [value]);

  useEffect(() => {
    if (!focus || !mapRef.current) return;
    mapRef.current.flyTo({
      center: [focus.lon, focus.lat],
      zoom: Math.max(mapRef.current.getZoom(), 17),
    });
  }, [focus]);

  return <div ref={containerRef} className={className} data-testid="place-picker-map" />;
};
