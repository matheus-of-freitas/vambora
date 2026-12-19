import { fetchVehicles } from "@/shared/api/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch, requestUrl } from "./helpers/fetch";
const sample = [
  {
    vehicle_id: "B11622",
    line_id: "363",
    recorded_at: "2026-05-09T14:00:00Z",
    sent_at: "2026-05-09T14:00:01Z",
    received_at: "2026-05-09T14:00:02Z",
    latitude: -22.9,
    longitude: -43.2,
    speed_kmh: 0,
  },
];

describe("fetchVehicles", () => {
  let fetchMock: ReturnType<typeof mockFetch>;
  beforeEach(() => {
    fetchMock = mockFetch(() => json(sample));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns parsed positions", async () => {
    const data = await fetchVehicles({ freshSeconds: 120 });
    expect(data).toHaveLength(1);
    expect(data[0]?.vehicle_id).toBe("B11622");
    expect(requestUrl(fetchMock).searchParams.get("fresh_seconds")).toBe("120");
  });

  it("encodes line_id", async () => {
    await fetchVehicles({ lineId: "485" });
    expect(requestUrl(fetchMock).searchParams.get("line_id")).toBe("485");
  });

  it("throws ApiError on 5xx", async () => {
    fetchMock.mockImplementation(() => json({ detail: "boom" }, 500));
    await expect(fetchVehicles()).rejects.toMatchObject({ name: "ApiError", status: 500 });
  });
});
