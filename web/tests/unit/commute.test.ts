import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultDirection, fmtDeparture, fmtDistance, sortOptions } from "@/features/commute/logic";
import { loadPlaces, savePlace } from "@/features/commute/places";
import { fetchDirectLines } from "@/shared/api/direct-lines";
import type { DirectLine } from "@/shared/api/direct-lines";
import { mockFetch, requestUrl } from "./helpers/fetch";

const option = (short: string, door: number): DirectLine =>
  ({ short_name: short, door_to_door_seconds: door }) as DirectLine;

describe("sortOptions", () => {
  it("puts pinned lines first, then fastest", () => {
    const sorted = sortOptions(
      [option("456", 600), option("711", 800), option("239", 700), option("LECD150", 500)],
      (s) => s === "711" || s === "239",
    );
    expect(sorted.map((o) => o.short_name)).toEqual(["239", "711", "LECD150", "456"]);
  });
});

describe("defaultDirection", () => {
  it("goes to UERJ in the morning and home from noon", () => {
    expect(defaultDirection(7 * 3600)).toBe("ida");
    expect(defaultDirection(12 * 3600)).toBe("volta");
    expect(defaultDirection(18 * 3600 + 30 * 60)).toBe("volta");
  });
});

describe("fmtDeparture", () => {
  it("uses minutes under an hour and the clock beyond", () => {
    expect(fmtDeparture(30, "07:00:30")).toBe("agora");
    expect(fmtDeparture(12 * 60, "07:12:00")).toBe("12 min");
    expect(fmtDeparture(2 * 3600, "09:00:00")).toBe("09:00");
  });
});

describe("fmtDistance", () => {
  it("switches to km from 1000 m", () => {
    expect(fmtDistance(78.4)).toBe("78 m");
    expect(fmtDistance(1250)).toBe("1.3 km");
  });
});

describe("places storage", () => {
  beforeEach(() => window.localStorage.clear());

  it("defaults to UERJ only", () => {
    const places = loadPlaces();
    expect(places.casa).toBeUndefined();
    expect(places.uerj?.label).toBe("UERJ");
  });

  it("persists casa and ignores garbage", () => {
    savePlace("casa", { label: "Casa", lat: -22.92, lon: -43.21 });
    expect(loadPlaces().casa).toEqual({ label: "Casa", lat: -22.92, lon: -43.21 });

    window.localStorage.setItem("vambora:places:v1", '{"casa": {"lat": "x"}}');
    expect(loadPlaces().casa).toBeUndefined();
    window.localStorage.setItem("vambora:places:v1", "not json");
    expect(loadPlaces().uerj?.label).toBe("UERJ");
  });
});

describe("fetchDirectLines", () => {
  it("builds the query string", async () => {
    const fetchMock = mockFetch();
    await fetchDirectLines(
      { lat: -22.9, lon: -43.2 },
      { lat: -22.91, lon: -43.23 },
      { radiusM: 300 },
    );
    const url = requestUrl(fetchMock);
    expect(url.pathname).toBe("/trips/direct");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from_lat: "-22.9",
      from_lon: "-43.2",
      to_lat: "-22.91",
      to_lon: "-43.23",
      radius_m: "300",
    });
    vi.unstubAllGlobals();
  });
});
