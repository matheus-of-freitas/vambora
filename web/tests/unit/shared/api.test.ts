import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/storage/bundle", () => ({ getBundle: vi.fn() }));

import { createAlertRule, deleteAlertRule, listAlertRules } from "@/shared/api/alerts";
import { fetchDirectLines } from "@/shared/api/direct-lines";
import { ApiError, apiBaseUrl, unwrap } from "@/shared/api/http";
import { fetchLineRealtime } from "@/shared/api/line-realtime";
import { fetchLineShape } from "@/shared/api/line-shape";
import { searchPlaces } from "@/shared/api/places";
import { fetchBundle, fetchSnapshotLatest, isOfflineBundle } from "@/shared/api/snapshot";
import { fetchStop } from "@/shared/api/stop";
import { fetchStopArrivals } from "@/shared/api/stop-arrivals";
import { fetchStopPredictions } from "@/shared/api/stop-predictions";
import { fetchNearbyStops } from "@/shared/api/stops";
import { planTrip } from "@/shared/api/trip-plan";
import { fetchVehicleHistory } from "@/shared/api/vehicle-history";
import { getBundle } from "@/shared/storage/bundle";
import { json, mockFetch, requestUrl } from "../helpers/fetch";
import {
  alertRule,
  arrival,
  bundle,
  directLine,
  itinerary,
  lineRealtime,
  prediction,
  snapshotLatest,
  stop,
  vehicle,
} from "../helpers/fixtures";

const mockedGetBundle = vi.mocked(getBundle);

const abortError = () => new DOMException("aborted", "AbortError");
const failWith = (err: unknown) =>
  mockFetch(() => {
    throw err;
  });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("http", () => {
  it("apiBaseUrl strips a trailing slash and defaults to localhost", () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example/");
    expect(apiBaseUrl()).toBe("https://api.example");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", undefined);
    expect(apiBaseUrl()).toBe("http://localhost:8002");
  });

  it("unwrap returns data, null on 404 when asked, else throws ApiError", () => {
    const ok = new Response(null, { status: 200 });
    const notFound = new Response(null, { status: 404 });
    expect(unwrap("x", { data: 1, response: ok })).toBe(1);
    expect(unwrap("x", { response: notFound }, { nullOn404: true })).toBeNull();
    expect(() => unwrap("x", { response: notFound })).toThrow(ApiError);
    // 2xx without a body is still an error.
    expect(() => unwrap("x", { response: ok })).toThrow("x: HTTP 200");
  });

  it("ApiError carries a string detail and ignores non-string detail", () => {
    const res = new Response(null, { status: 422 });
    try {
      unwrap("ep", { error: { detail: [{ msg: "bad" }] }, response: res });
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).detail).toBeUndefined();
      expect((err as ApiError).message).toBe("ep: HTTP 422");
    }
    const withDetail = new ApiError("ep", 400, "nope");
    expect(withDetail.message).toBe("nope");
    expect(withDetail.name).toBe("ApiError");
  });
});

describe("alerts", () => {
  it("lists rules for a device", async () => {
    const fetchMock = mockFetch(() => json([alertRule()]));
    const rules = await listAlertRules("dev-1");
    expect(rules).toHaveLength(1);
    const url = requestUrl(fetchMock);
    expect(url.pathname).toBe("/alerts/rules");
    expect(url.searchParams.get("device_id")).toBe("dev-1");
  });

  it("creates a rule with a JSON body", async () => {
    const fetchMock = mockFetch(() => json(alertRule({ id: "new" }), 201));
    const input = { device_id: "d", line_short_name: "711", stop_id: "S1", threshold_minutes: 3 };
    const rule = await createAlertRule(input);
    expect(rule.id).toBe("new");
    const req = fetchMock.mock.calls[0]?.[0];
    expect(req?.method).toBe("POST");
    expect(await req?.json()).toEqual(input);
  });

  it("maps a 400 to a plain Error with the backend detail", async () => {
    mockFetch(() => json({ detail: "Linha desconhecida" }, 400));
    const p = createAlertRule({
      device_id: "d",
      line_short_name: "x",
      stop_id: "S",
      threshold_minutes: 1,
    });
    await expect(p).rejects.toThrow("Linha desconhecida");
    await expect(p).rejects.not.toBeInstanceOf(ApiError);
  });

  it("maps a 400 without detail to a generic message", async () => {
    mockFetch(() => json({}, 400));
    await expect(
      createAlertRule({ device_id: "d", line_short_name: "x", stop_id: "S", threshold_minutes: 1 }),
    ).rejects.toThrow("Pedido inválido");
  });

  it("rethrows other create failures as ApiError", async () => {
    mockFetch(() => json({ detail: "boom" }, 500));
    await expect(
      createAlertRule({ device_id: "d", line_short_name: "x", stop_id: "S", threshold_minutes: 1 }),
    ).rejects.toMatchObject({ name: "ApiError", status: 500 });
  });

  it("delete accepts 204 and 404, throws otherwise", async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));
    await expect(deleteAlertRule("r1")).resolves.toBeUndefined();
    expect(requestUrl(fetchMock).pathname).toBe("/alerts/rules/r1");
    expect(fetchMock.mock.calls[0]?.[0].method).toBe("DELETE");

    fetchMock.mockImplementation(() => new Response(null, { status: 404 }));
    await expect(deleteAlertRule("r1")).resolves.toBeUndefined();

    fetchMock.mockImplementation(() => new Response(null, { status: 500 }));
    await expect(deleteAlertRule("r1")).rejects.toMatchObject({ status: 500 });
  });
});

describe("simple GET endpoints", () => {
  it("fetchStopArrivals passes limit and path", async () => {
    const fetchMock = mockFetch(() => json([arrival()]));
    expect(await fetchStopArrivals("S 1", { limit: 5 })).toHaveLength(1);
    const url = requestUrl(fetchMock);
    expect(url.pathname).toBe("/stops/S%201/arrivals");
    expect(url.searchParams.get("limit")).toBe("5");
  });

  it("fetchStopArrivals throws ApiError on 500", async () => {
    mockFetch(() => json({}, 500));
    await expect(fetchStopArrivals("S1")).rejects.toBeInstanceOf(ApiError);
  });

  it("fetchStopPredictions passes limit and path", async () => {
    const fetchMock = mockFetch(() => json([prediction()]));
    expect(await fetchStopPredictions("S1", { limit: 8 })).toHaveLength(1);
    const url = requestUrl(fetchMock);
    expect(url.pathname).toBe("/stops/S1/predictions");
    expect(url.searchParams.get("limit")).toBe("8");
  });

  it("fetchStopPredictions throws ApiError on 503", async () => {
    mockFetch(() => json({ detail: "down" }, 503));
    await expect(fetchStopPredictions("S1")).rejects.toMatchObject({ status: 503, detail: "down" });
  });

  it("fetchVehicleHistory returns positions, [] on 404", async () => {
    const fetchMock = mockFetch(() => json([vehicle()]));
    expect(await fetchVehicleHistory("B1", { limit: 10 })).toHaveLength(1);
    expect(requestUrl(fetchMock).pathname).toBe("/vehicles/B1");
    expect(requestUrl(fetchMock).searchParams.get("limit")).toBe("10");
    fetchMock.mockImplementation(() => json({}, 404));
    expect(await fetchVehicleHistory("B1")).toEqual([]);
    fetchMock.mockImplementation(() => json({}, 500));
    await expect(fetchVehicleHistory("B1")).rejects.toBeInstanceOf(ApiError);
  });

  it("fetchDirectLines returns options and throws ApiError on 422", async () => {
    const fetchMock = mockFetch(() => json([directLine()]));
    const out = await fetchDirectLines({ lat: 1, lon: 2 }, { lat: 3, lon: 4 });
    expect(out[0]?.short_name).toBe("711");
    expect(requestUrl(fetchMock).searchParams.has("radius_m")).toBe(false);
    fetchMock.mockImplementation(() => json({ detail: [] }, 422));
    await expect(fetchDirectLines({ lat: 1, lon: 2 }, { lat: 3, lon: 4 })).rejects.toBeInstanceOf(
      ApiError,
    );
  });
});

describe("planTrip", () => {
  it("POSTs defaults (no depart_at, 3 itineraries)", async () => {
    const fetchMock = mockFetch(() => json([itinerary()]));
    const out = await planTrip({ origin: { lat: 1, lon: 2 }, destination: { lat: 3, lon: 4 } });
    expect(out).toHaveLength(1);
    const req = fetchMock.mock.calls[0]?.[0];
    expect(new URL(req?.url ?? "").pathname).toBe("/trips/plan");
    expect(await req?.json()).toEqual({
      origin: { lat: 1, lon: 2 },
      destination: { lat: 3, lon: 4 },
      depart_at: null,
      max_itineraries: 3,
    });
  });

  it("forwards departAt and maxItineraries; errors become ApiError", async () => {
    const fetchMock = mockFetch(() => json([]));
    await planTrip({
      origin: { lat: 1, lon: 2 },
      destination: { lat: 3, lon: 4 },
      departAt: "2026-05-11T10:00:00Z",
      maxItineraries: 1,
    });
    expect(await fetchMock.mock.calls[0]?.[0].json()).toMatchObject({
      depart_at: "2026-05-11T10:00:00Z",
      max_itineraries: 1,
    });
    fetchMock.mockImplementation(() => json({ detail: "OTP down" }, 502));
    await expect(
      planTrip({ origin: { lat: 1, lon: 2 }, destination: { lat: 3, lon: 4 } }),
    ).rejects.toMatchObject({ status: 502, message: "OTP down" });
  });
});

describe("fetchStop", () => {
  it("returns the stop, or null on 404", async () => {
    const fetchMock = mockFetch(() => json(stop()));
    expect((await fetchStop("S1"))?.name).toBe("Parada Um");
    fetchMock.mockImplementation(() => json({ detail: "not found" }, 404));
    expect(await fetchStop("S1")).toBeNull();
    expect(mockedGetBundle).not.toHaveBeenCalled();
  });

  it("propagates AbortError without consulting the bundle", async () => {
    failWith(abortError());
    await expect(fetchStop("S1")).rejects.toMatchObject({ name: "AbortError" });
    expect(mockedGetBundle).not.toHaveBeenCalled();
  });

  it("falls back to the bundle on a 5xx too", async () => {
    mockFetch(() => json({}, 500));
    mockedGetBundle.mockResolvedValue(bundle());
    expect((await fetchStop("S1"))?.stop_id).toBe("S1");
  });

  it("rethrows when there is no bundle", async () => {
    failWith(new TypeError("Failed to fetch"));
    mockedGetBundle.mockResolvedValue(null);
    await expect(fetchStop("S1")).rejects.toThrow("Failed to fetch");
  });
});

describe("fetchNearbyStops", () => {
  it("passes all query params", async () => {
    const fetchMock = mockFetch(() => json([stop()]));
    await fetchNearbyStops({ lat: -22.9, lon: -43.2, radiusM: 300, limit: 5 });
    expect(Object.fromEntries(requestUrl(fetchMock).searchParams)).toEqual({
      lat: "-22.9",
      lon: "-43.2",
      radius_m: "300",
      limit: "5",
    });
  });

  it("propagates AbortError", async () => {
    failWith(abortError());
    await expect(fetchNearbyStops({ lat: 0, lon: 0 })).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("offline with defaults: 500 m radius, empty without a bundle", async () => {
    failWith(new TypeError("offline"));
    mockedGetBundle.mockResolvedValue(
      bundle({
        stops: [
          { stop_id: "near", name: "n", code: null, lat: -22.9, lon: -43.2 },
          { stop_id: "far", name: "f", code: null, lat: -22.91, lon: -43.2 }, // ~1.1 km
        ],
      }),
    );
    const near = await fetchNearbyStops({ lat: -22.9, lon: -43.2 });
    expect(near.map((s) => s.stop_id)).toEqual(["near"]);
    mockedGetBundle.mockResolvedValue(null);
    expect(await fetchNearbyStops({ lat: -22.9, lon: -43.2 })).toEqual([]);
  });
});

describe("fetchLineRealtime", () => {
  it("returns data, passes fresh_seconds, null on 404", async () => {
    const fetchMock = mockFetch(() => json(lineRealtime()));
    expect((await fetchLineRealtime("485", { freshSeconds: 600 }))?.routes).toHaveLength(1);
    expect(requestUrl(fetchMock).pathname).toBe("/lines/485/realtime");
    expect(requestUrl(fetchMock).searchParams.get("fresh_seconds")).toBe("600");
    fetchMock.mockImplementation(() => json({}, 404));
    expect(await fetchLineRealtime("485")).toBeNull();
  });

  it("propagates AbortError", async () => {
    failWith(abortError());
    await expect(fetchLineRealtime("485")).rejects.toMatchObject({ name: "AbortError" });
    expect(mockedGetBundle).not.toHaveBeenCalled();
  });

  it("falls back to bundle routes when offline", async () => {
    failWith(new TypeError("offline"));
    mockedGetBundle.mockResolvedValue(bundle());
    const rt = await fetchLineRealtime("485");
    expect(rt).toEqual({
      routes: [
        {
          route_id: "R485",
          agency_id: "",
          short_name: "485",
          long_name: "Gávea – Centro",
          route_type: 700,
          color: null,
          text_color: null,
        },
      ],
      vehicles: [],
    });
  });
});

describe("fetchLineShape", () => {
  it("returns null on 404", async () => {
    mockFetch(() => json({}, 404));
    expect(await fetchLineShape("485")).toBeNull();
  });

  it("propagates AbortError", async () => {
    failWith(abortError());
    await expect(fetchLineShape("485")).rejects.toMatchObject({ name: "AbortError" });
    expect(mockedGetBundle).not.toHaveBeenCalled();
  });

  it("rethrows when the bundle has an empty polyline list or is absent", async () => {
    failWith(new TypeError("offline"));
    mockedGetBundle.mockResolvedValue(bundle({ line_shapes: { "485": [] } }));
    await expect(fetchLineShape("485")).rejects.toThrow("offline");
    mockedGetBundle.mockResolvedValue(null);
    await expect(fetchLineShape("485")).rejects.toThrow("offline");
  });
});

describe("snapshot", () => {
  it("fetchSnapshotLatest returns the DTO or null on 404", async () => {
    const fetchMock = mockFetch(() => json(snapshotLatest()));
    expect((await fetchSnapshotLatest())?.url).toBe("/snapshots/v2/bundle.json.gz");
    expect(requestUrl(fetchMock).pathname).toBe("/snapshots/latest");
    fetchMock.mockImplementation(() => json({}, 404));
    expect(await fetchSnapshotLatest()).toBeNull();
  });

  it("fetchBundle downloads from the API base and validates", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example");
    const fetchMock = mockFetch(() => json(bundle()));
    const b = await fetchBundle("/snapshots/v2/bundle.json.gz");
    expect(b.meta.version).toBe("v2");
    expect(requestUrl(fetchMock).href).toBe("https://api.example/snapshots/v2/bundle.json.gz");
  });

  it("fetchBundle throws on non-2xx and on a malformed body", async () => {
    const fetchMock = mockFetch(() => json({}, 503));
    await expect(fetchBundle("/b")).rejects.toMatchObject({ name: "ApiError", status: 503 });
    fetchMock.mockImplementation(() => json({ meta: {} }));
    await expect(fetchBundle("/b")).rejects.toMatchObject({ detail: "malformed bundle" });
  });

  it("isOfflineBundle checks the top-level shape", () => {
    expect(isOfflineBundle(bundle())).toBe(true);
    expect(isOfflineBundle(null)).toBe(false);
    expect(isOfflineBundle([])).toBe(false);
    expect(isOfflineBundle({ ...bundle(), meta: { version: 1 } })).toBe(false);
    expect(isOfflineBundle({ ...bundle(), routes: {} })).toBe(false);
    expect(isOfflineBundle({ ...bundle(), stops: null })).toBe(false);
    expect(isOfflineBundle({ ...bundle(), line_shapes: [] })).toBe(false);
    expect(isOfflineBundle({ ...bundle(), headways: "x" })).toBe(false);
    expect(isOfflineBundle({ ...bundle(), stop_lines: undefined })).toBe(false);
  });
});

describe("searchPlaces", () => {
  it("sends q and limit to /places/search and returns the places", async () => {
    const place = { label: "Rua X", detail: "", latitude: -22.9, longitude: -43.2 };
    const fetchMock = mockFetch(() => json([place]));
    expect(await searchPlaces("rua x", { limit: 3 })).toEqual([place]);
    const url = requestUrl(fetchMock);
    expect(url.pathname).toBe("/places/search");
    expect(url.searchParams.get("q")).toBe("rua x");
    expect(url.searchParams.get("limit")).toBe("3");
  });
});
