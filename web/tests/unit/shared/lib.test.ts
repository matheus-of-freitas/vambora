import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/storage/bundle", () => ({ getBundle: vi.fn() }));

import { BRAND } from "@/shared/lib/branding";
import { useNowSecondsBRT } from "@/shared/lib/clock";
import { getDeviceId } from "@/shared/lib/device";
import {
  isAbort,
  offlineLineRealtime,
  offlineNearbyStops,
  offlineStop,
  offlineStopLines,
} from "@/shared/lib/offline";
import { cn } from "@/shared/lib/utils";
import { getBundle } from "@/shared/storage/bundle";
import { bundle } from "../helpers/fixtures";

const mockedGetBundle = vi.mocked(getBundle);

describe("useNowSecondsBRT", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 10:00:05 UTC == 07:00:05 BRT (UTC-3).
    vi.setSystemTime(new Date("2026-05-11T10:00:05Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns BRT seconds since midnight and ticks on the interval", () => {
    const { result, unmount } = renderHook(() => useNowSecondsBRT(1000));
    expect(result.current).toBe(7 * 3600 + 5);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(7 * 3600 + 65);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("wraps around BRT midnight (01:30 UTC is 22:30 BRT the previous day)", () => {
    vi.setSystemTime(new Date("2026-05-11T01:30:00Z"));
    const { result } = renderHook(() => useNowSecondsBRT());
    expect(result.current).toBe(22 * 3600 + 30 * 60);
  });
});

describe("getDeviceId", () => {
  beforeEach(() => window.localStorage.clear());

  it("creates a UUID once and reuses it", () => {
    const id = getDeviceId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(window.localStorage.getItem("vambora-device-id")).toBe(id);
    expect(getDeviceId()).toBe(id);
  });

  it("returns the stored id", () => {
    window.localStorage.setItem("vambora-device-id", "fixed");
    expect(getDeviceId()).toBe("fixed");
  });
});

describe("cn / branding", () => {
  it("merges tailwind classes, last wins", () => {
    expect(cn("p-2", false, "text-sm", "p-4")).toBe("text-sm p-4");
  });

  it("exposes literal brand hex values", () => {
    expect(BRAND.themeColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(BRAND.backgroundColor).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("offline helpers", () => {
  afterEach(() => vi.clearAllMocks());

  it("isAbort only matches DOMException AbortError", () => {
    expect(isAbort(new DOMException("x", "AbortError"))).toBe(true);
    expect(isAbort(new DOMException("x", "NetworkError"))).toBe(false);
    expect(isAbort(new Error("AbortError"))).toBe(false);
  });

  it("everything is empty/null without a bundle", async () => {
    mockedGetBundle.mockResolvedValue(null);
    expect(await offlineStop("S1")).toBeNull();
    expect(await offlineNearbyStops(0, 0, 100, 10)).toEqual([]);
    expect(await offlineLineRealtime("485")).toBeNull();
    expect(await offlineStopLines("S1")).toEqual([]);
  });

  it("offlineNearbyStops respects the limit", async () => {
    mockedGetBundle.mockResolvedValue(
      bundle({
        stops: [
          { stop_id: "a", name: "a", code: null, lat: -22.9, lon: -43.2 },
          { stop_id: "b", name: "b", code: "B", lat: -22.9001, lon: -43.2 },
        ],
      }),
    );
    const out = await offlineNearbyStops(-22.9, -43.2, 1000, 1);
    expect(out.map((s) => s.stop_id)).toEqual(["a"]);
  });

  it("offlineStopLines is empty for an unknown stop", async () => {
    mockedGetBundle.mockResolvedValue(bundle());
    expect(await offlineStopLines("nope")).toEqual([]);
    expect(await offlineStopLines("S1")).toEqual([{ short_name: "485", headway_minutes: 10 }]);
  });
});
