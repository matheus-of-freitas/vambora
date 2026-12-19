"use client";

// Saved commute places. Kept on the device only (localStorage): the home
// location never leaves the browser except as query coordinates to our own API.

export type PlaceKey = "casa" | "uerj";

export interface Place {
  label: string;
  lat: number;
  lon: number;
}

export const PLACE_LABEL: Record<PlaceKey, string> = { casa: "Casa", uerj: "UERJ" };

const STORAGE_KEY = "vambora:places:v1";

// UERJ campus Maracanã (Pavilhão João Lyra Filho, Rua São Francisco Xavier 524).
export const DEFAULT_PLACES: Partial<Record<PlaceKey, Place>> = {
  uerj: { label: "UERJ", lat: -22.9116, lon: -43.2365 },
};

const isPlace = (v: unknown): v is Place =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Place).lat === "number" &&
  typeof (v as Place).lon === "number" &&
  typeof (v as Place).label === "string";

export const loadPlaces = (): Partial<Record<PlaceKey, Place>> => {
  if (typeof window === "undefined") return { ...DEFAULT_PLACES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const out: Partial<Record<PlaceKey, Place>> = { ...DEFAULT_PLACES };
    if (typeof parsed === "object" && parsed !== null) {
      for (const key of ["casa", "uerj"] as const) {
        const v = (parsed as Record<string, unknown>)[key];
        if (isPlace(v)) out[key] = v;
      }
    }
    return out;
  } catch {
    return { ...DEFAULT_PLACES };
  }
};

export const savePlace = (key: PlaceKey, place: Place): Partial<Record<PlaceKey, Place>> => {
  const next = { ...loadPlaces(), [key]: place };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
};
