import "fake-indexeddb/auto";

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/storage/bundle", () => ({
  getBundle: vi.fn(),
  getBundleMeta: vi.fn(),
  saveBundle: vi.fn(),
}));

import type { PlanTripRequest } from "@/shared/api/trip-plan";
import { useAlerts } from "@/shared/hooks/use-alerts";
import { useFavorites } from "@/shared/hooks/use-favorites";
import { useLineRealtime } from "@/shared/hooks/use-line-realtime";
import { useLineShape } from "@/shared/hooks/use-line-shape";
import { useLiveVehicles } from "@/shared/hooks/use-live-vehicles";
import { useNearbyStops } from "@/shared/hooks/use-nearby-stops";
import { useOfflineBundle } from "@/shared/hooks/use-offline-bundle";
import { useOfflineStopLines } from "@/shared/hooks/use-offline-stop-lines";
import { useStop } from "@/shared/hooks/use-stop";
import { useStopArrivals } from "@/shared/hooks/use-stop-arrivals";
import { useStopPredictions } from "@/shared/hooks/use-stop-predictions";
import { useTripPlan } from "@/shared/hooks/use-trip-plan";
import { useVehicleHistory } from "@/shared/hooks/use-vehicle-history";
import { getBundle, getBundleMeta, saveBundle } from "@/shared/storage/bundle";
import { json, mockFetch, requestUrl } from "../helpers/fetch";
import {
  alertRule,
  arrival,
  bundle,
  itinerary,
  lineRealtime,
  prediction,
  snapshotLatest,
  stop,
  vehicle,
} from "../helpers/fixtures";
import { renderHookWithQuery } from "../helpers/render";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("query hooks", () => {
  it("useLiveVehicles fetches fresh vehicles for a line", async () => {
    const fetchMock = mockFetch(() => json([vehicle()]));
    const { result } = renderHookWithQuery(() => useLiveVehicles("485"));
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(requestUrl(fetchMock).searchParams.get("fresh_seconds")).toBe("180");
    expect(requestUrl(fetchMock).searchParams.get("line_id")).toBe("485");
  });

  it("useLiveVehicles surfaces errors", async () => {
    mockFetch(() => json({}, 500));
    const { result } = renderHookWithQuery(() => useLiveVehicles());
    await waitFor(() => expect(result.current.error).toBeTruthy());
  });

  it("useLineRealtime asks for 10 minutes of freshness", async () => {
    const fetchMock = mockFetch(() => json(lineRealtime()));
    const { result } = renderHookWithQuery(() => useLineRealtime("485"));
    await waitFor(() => expect(result.current.data?.routes).toHaveLength(1));
    expect(requestUrl(fetchMock).searchParams.get("fresh_seconds")).toBe("600");
  });

  it("useLineShape returns the shape", async () => {
    mockFetch(() => json({ type: "FeatureCollection", features: [] }));
    const { result } = renderHookWithQuery(() => useLineShape("485"));
    await waitFor(() => expect(result.current.data?.type).toBe("FeatureCollection"));
  });

  it("useStop / useStopArrivals / useStopPredictions", async () => {
    const fetchMock = mockFetch((req) => {
      const path = new URL(req.url).pathname;
      if (path.endsWith("/arrivals")) return json([arrival()]);
      if (path.endsWith("/predictions")) return json([prediction()]);
      return json(stop());
    });
    const s = renderHookWithQuery(() => useStop("S1"));
    const a = renderHookWithQuery(() => useStopArrivals("S1"));
    const p = renderHookWithQuery(() => useStopPredictions("S1", 3));
    await waitFor(() => expect(s.result.current.data?.stop_id).toBe("S1"));
    await waitFor(() => expect(a.result.current.data).toHaveLength(1));
    await waitFor(() => expect(p.result.current.data).toHaveLength(1));
    const limits = fetchMock.mock.calls.map((c) => new URL(c[0].url).searchParams.get("limit"));
    expect(limits).toEqual(expect.arrayContaining(["10", "3"]));
  });

  it("useNearbyStops is disabled without a center and queries with one", async () => {
    const fetchMock = mockFetch(() => json([stop()]));
    const idle = renderHookWithQuery(() => useNearbyStops(undefined));
    expect(idle.result.current.isLoading).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const { result } = renderHookWithQuery(() =>
      useNearbyStops({ latitude: -22.9, longitude: -43.2 }, 800),
    );
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(Object.fromEntries(requestUrl(fetchMock).searchParams)).toEqual({
      lat: "-22.9",
      lon: "-43.2",
      radius_m: "800",
      limit: "500",
    });
  });

  it("useVehicleHistory is disabled for null and fetches for an id", async () => {
    const fetchMock = mockFetch(() => json([vehicle()]));
    renderHookWithQuery(() => useVehicleHistory(null));
    expect(fetchMock).not.toHaveBeenCalled();
    const { result } = renderHookWithQuery(() => useVehicleHistory("B1", 5));
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(requestUrl(fetchMock).searchParams.get("limit")).toBe("5");
  });

  it("useTripPlan waits for a request, then plans", async () => {
    const fetchMock = mockFetch(() => json([itinerary()]));
    let request: PlanTripRequest | null = null;
    const { result, rerender } = renderHookWithQuery(() => useTripPlan(request));
    expect(result.current.isFetching).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    request = { origin: { lat: 1, lon: 2 }, destination: { lat: 3, lon: 4 } };
    rerender();
    await waitFor(() => expect(result.current.data).toHaveLength(1));
  });

  it("useTripPlan does not retry errors", async () => {
    const fetchMock = mockFetch(() => json({}, 500));
    const req = { origin: { lat: 1, lon: 2 }, destination: { lat: 3, lon: 4 } };
    const { result } = renderHookWithQuery(() => useTripPlan(req));
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("useAlerts", () => {
  beforeEach(() => {
    window.localStorage.setItem("vambora-device-id", "dev-1");
  });

  it("lists rules for this device, creates and removes", async () => {
    let rules = [alertRule()];
    const fetchMock = mockFetch(async (req) => {
      if (req.method === "POST") {
        const body = (await req.json()) as { line_short_name: string };
        rules = [...rules, alertRule({ id: "r2", line_short_name: body.line_short_name })];
        return json(rules.at(-1), 201);
      }
      if (req.method === "DELETE") {
        rules = rules.filter((r) => !req.url.endsWith(`/${r.id}`));
        return new Response(null, { status: 204 });
      }
      return json(rules);
    });

    const { result } = renderHookWithQuery(() => useAlerts());
    await waitFor(() => expect(result.current.rules).toHaveLength(1));
    expect(result.current.deviceId).toBe("dev-1");
    expect(requestUrl(fetchMock).searchParams.get("device_id")).toBe("dev-1");

    await act(() =>
      result.current.create({ line_short_name: "239", stop_id: "S1", threshold_minutes: 4 }),
    );
    const post = fetchMock.mock.calls.find((c) => c[0].method === "POST");
    expect(post).toBeDefined();
    await waitFor(() => expect(result.current.rules).toHaveLength(2));
    expect(result.current.createError).toBeNull();

    await act(() => result.current.remove("r1"));
    await waitFor(() => expect(result.current.rules.map((r) => r.id)).toEqual(["r2"]));
  });

  it("exposes the backend's reason when a rule is rejected", async () => {
    mockFetch((req) =>
      req.method === "POST" ? json({ detail: "Parada desconhecida" }, 400) : json([]),
    );
    const { result } = renderHookWithQuery(() => useAlerts());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(() =>
      result.current.create({ line_short_name: "1", stop_id: "X", threshold_minutes: 1 }),
    );
    expect(result.current.createError).toBe("Parada desconhecida");
  });

  it("falls back to a generic message for non-Error rejections", async () => {
    mockFetch((req) => {
      if (req.method === "POST") throw "weird";
      return json([]);
    });
    const { result } = renderHookWithQuery(() => useAlerts());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(() =>
      result.current.create({ line_short_name: "1", stop_id: "X", threshold_minutes: 1 }),
    );
    expect(result.current.createError).toBe("Falha ao criar alerta");
  });
});

describe("useOfflineBundle", () => {
  const meta = bundle().meta;

  it("reports a stored bundle", async () => {
    vi.mocked(getBundleMeta).mockResolvedValue(meta);
    const { result } = renderHook(() => useOfflineBundle());
    expect(result.current.status).toBe("checking");
    await waitFor(() => expect(result.current.status).toBe("stored"));
    expect(result.current.meta).toEqual(meta);
  });

  it("treats a storage failure as absent", async () => {
    vi.mocked(getBundleMeta).mockRejectedValue(new Error("no idb"));
    const { result } = renderHook(() => useOfflineBundle());
    await waitFor(() => expect(result.current.status).toBe("absent"));
  });

  it("ignores the meta read after unmount", async () => {
    let resolve: (m: typeof meta | null) => void = () => {};
    vi.mocked(getBundleMeta).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { result, unmount } = renderHook(() => useOfflineBundle());
    unmount();
    await act(async () => resolve(meta));
    expect(result.current.status).toBe("checking");
  });

  it("downloads the latest bundle and stores it", async () => {
    vi.mocked(getBundleMeta).mockResolvedValue(null);
    vi.mocked(saveBundle).mockResolvedValue();
    const b = bundle();
    mockFetch((req) =>
      new URL(req.url).pathname === "/snapshots/latest" ? json(snapshotLatest()) : json(b),
    );
    const { result } = renderHook(() => useOfflineBundle());
    await waitFor(() => expect(result.current.status).toBe("absent"));
    await act(() => result.current.download());
    expect(saveBundle).toHaveBeenCalledWith(b);
    expect(result.current.status).toBe("stored");
    expect(result.current.meta).toEqual(b.meta);
    expect(result.current.error).toBeNull();
  });

  it("errors when the server has no snapshot", async () => {
    vi.mocked(getBundleMeta).mockResolvedValue(null);
    mockFetch(() => json({}, 404));
    const { result } = renderHook(() => useOfflineBundle());
    await waitFor(() => expect(result.current.status).toBe("absent"));
    await act(() => result.current.download());
    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe("Nenhum pacote disponível no servidor.");
  });

  it("errors when the download fails", async () => {
    vi.mocked(getBundleMeta).mockResolvedValue(null);
    mockFetch(() => {
      throw new TypeError("offline");
    });
    const { result } = renderHook(() => useOfflineBundle());
    await waitFor(() => expect(result.current.status).toBe("absent"));
    await act(() => result.current.download());
    expect(result.current.status).toBe("error");
    expect(result.current.error).toMatch(/Falha ao baixar/);
  });
});

describe("useOfflineStopLines", () => {
  it("reads lines from the bundle", async () => {
    vi.mocked(getBundle).mockResolvedValue(bundle());
    const { result } = renderHook(() => useOfflineStopLines("S1"));
    expect(result.current).toEqual([]);
    await waitFor(() =>
      expect(result.current).toEqual([{ short_name: "485", headway_minutes: 10 }]),
    );
  });

  it("returns [] when the bundle read fails", async () => {
    vi.mocked(getBundle).mockRejectedValue(new Error("idb"));
    const { result } = renderHook(() => useOfflineStopLines("S1"));
    await act(async () => {});
    expect(result.current).toEqual([]);
  });
});

describe("useFavorites (zustand + IndexedDB)", () => {
  it("hydrates, toggles lines and stops", async () => {
    const { result } = renderHook(() => useFavorites());
    expect(result.current.hydrated).toBe(false);
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    expect(result.current.favorites).toEqual([]);

    await act(() => result.current.toggleLine("711"));
    expect(result.current.isFavoriteLine("711")).toBe(true);
    expect(result.current.isFavoriteLine("239")).toBe(false);

    await act(() => result.current.toggleStop("S1", "Estácio"));
    expect(result.current.isFavoriteStop("S1")).toBe(true);
    expect(result.current.favorites).toHaveLength(2);

    await act(() => result.current.toggleLine("711"));
    await act(() => result.current.toggleStop("S1", "Estácio"));
    expect(result.current.favorites).toEqual([]);
    expect(result.current.isFavoriteStop("S1")).toBe(false);
  });

  it("shares state across consumers and hydrates only once", async () => {
    const a = renderHook(() => useFavorites());
    await waitFor(() => expect(a.result.current.hydrated).toBe(true));
    await act(() => a.result.current.toggleLine("239"));
    const b = renderHook(() => useFavorites());
    expect(b.result.current.isFavoriteLine("239")).toBe(true);
    await act(() => b.result.current.toggleLine("239"));
    expect(a.result.current.favorites).toEqual([]);
  });
});
