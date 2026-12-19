import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/storage/bundle", () => ({ getBundle: vi.fn(async () => null) }));
vi.mock("@/shared/hooks/use-favorites", () => ({
  useFavorites: () => ({ hydrated: true, isFavoriteStop: () => false, toggleStop: vi.fn() }),
}));
vi.mock("@/shared/components/map/single-stop-map", () => ({
  SingleStopMap: ({ latitude, longitude }: { latitude: number; longitude: number }) => (
    <div data-testid="map">{`${latitude},${longitude}`}</div>
  ),
}));

import { StopDetail } from "@/features/stops/stop-detail";
import type { AlertRule } from "@/shared/api/alerts";
import type { ScheduledArrival } from "@/shared/api/stop-arrivals";
import type { ArrivalPrediction } from "@/shared/api/stop-predictions";
import type { Stop } from "@/shared/api/stops";
import { getBundle } from "@/shared/storage/bundle";
import { json, mockFetch } from "../helpers/fetch";
import { alertRule, arrival, bundle, prediction, stop } from "../helpers/fixtures";
import { renderWithQuery } from "../helpers/render";

const NOW = 7 * 3600; // 07:00 BRT

interface Backend {
  stop: Stop | "404" | "offline";
  predictions: ArrivalPrediction[];
  arrivals: ScheduledArrival[];
  rules: AlertRule[];
  createStatus: number;
}

const posted: unknown[] = [];

const serve = (over: Partial<Backend> = {}) => {
  const b: Backend = {
    stop: stop(),
    predictions: [],
    arrivals: [],
    rules: [],
    createStatus: 201,
    ...over,
  };
  return mockFetch(async (req) => {
    const path = new URL(req.url).pathname;
    if (path === "/alerts/rules" && req.method === "POST") {
      if (b.createStatus !== 201) return json({ detail: "Linha não passa aqui" }, b.createStatus);
      const input = (await req.json()) as Omit<
        AlertRule,
        "id" | "created_at" | "last_triggered_at"
      >;
      posted.push(input);
      const rule = alertRule({ ...input, id: `r${b.rules.length + 1}` });
      b.rules = [...b.rules, rule];
      return json(rule, 201);
    }
    if (path.startsWith("/alerts/rules/") && req.method === "DELETE") {
      b.rules = b.rules.filter((r) => !path.endsWith(`/${r.id}`));
      return new Response(null, { status: 204 });
    }
    if (path === "/alerts/rules") return json(b.rules);
    if (path.endsWith("/predictions")) return json(b.predictions);
    if (path.endsWith("/arrivals")) return json(b.arrivals);
    if (b.stop === "offline") throw new TypeError("offline");
    if (b.stop === "404") return json({ detail: "not found" }, 404);
    return json(b.stop);
  });
};

beforeEach(() => {
  posted.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-05-11T07:00:00-03:00"));
  window.localStorage.setItem("vambora-device-id", "dev-1");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(getBundle).mockResolvedValue(null);
});

describe("StopDetail — stop states", () => {
  it("shows a skeleton and placeholder title while loading", () => {
    mockFetch(() => new Promise<Response>(() => {}));
    const { container } = renderWithQuery(<StopDetail stopId="S1" />);
    expect(screen.getByRole("heading", { name: "Parada" })).toBeTruthy();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByTestId("map")).toBeNull();
  });

  it("shows not-found on 404", async () => {
    serve({ stop: "404" });
    renderWithQuery(<StopDetail stopId="S1" />);
    expect(await screen.findByText("Parada não encontrada no catálogo.")).toBeTruthy();
  });

  it("shows an error when offline without a bundle", async () => {
    serve({ stop: "offline" });
    renderWithQuery(<StopDetail stopId="S1" />);
    expect(await screen.findByText("Não foi possível carregar a parada.")).toBeTruthy();
  });

  it("shows stop details, live predictions and scheduled arrivals", async () => {
    serve({
      stop: stop({ code: "C1", parent_station: "P1", wheelchair_boarding: 1 }),
      predictions: [
        prediction({
          line_short_name: "711",
          eta_minutes: 4,
          distance_m: 812,
          route_color: "FF0000",
        }),
        prediction({ line_short_name: "239", eta_minutes: 9, distance_m: 2345, vehicle_id: "V2" }),
      ],
      arrivals: [
        arrival({ trip_id: "t1", arrival_seconds: NOW + 30, arrival_time: "07:00:30" }),
        arrival({
          trip_id: "t2",
          arrival_seconds: NOW + 600,
          arrival_time: "07:10:00",
          route_short_name: "239",
          headsign: "Centro",
          route_color: "00FF00",
        }),
        arrival({ trip_id: "t3", arrival_seconds: NOW + 7200, arrival_time: "09:00:00" }),
        arrival({ trip_id: "t4", arrival_seconds: NOW - 300, arrival_time: "06:55:00" }),
      ],
    });
    renderWithQuery(<StopDetail stopId="S1" />);

    expect(await screen.findByRole("heading", { name: "Parada Um" })).toBeTruthy();
    expect(screen.getByTestId("map").textContent).toBe("-22.9,-43.2");
    expect(screen.getByText("ID: S1")).toBeTruthy();
    expect(screen.getByText("Código: C1")).toBeTruthy();
    expect(screen.getByText("Estação pai: P1")).toBeTruthy();
    expect(screen.getByText("Acessível para cadeirantes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Adicionar aos favoritos" })).toBeTruthy();

    expect(await screen.findByText("Ao vivo")).toBeTruthy();
    expect(screen.getByText("812 m")).toBeTruthy();
    expect(screen.getByText("2.3 km")).toBeTruthy();

    expect(await screen.findByText("07:10:00")).toBeTruthy();
    expect(screen.getByText("agora")).toBeTruthy();
    expect(screen.getByText("em 10 min")).toBeTruthy();
    expect(screen.getByText("Centro")).toBeTruthy();
    // >1h ahead and already gone: absolute time only, no relative label.
    expect(screen.getByText("09:00:00")).toBeTruthy();
    expect(screen.getByText("06:55:00")).toBeTruthy();
    expect(screen.getAllByText(/^em \d+ min$/)).toHaveLength(1);

    // Alert line options come from predictions + arrivals, sorted.
    const select = screen.getByLabelText("Linha do alerta") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["239", "711"]);
  });

  it("without live data or schedule, lists offline lines from the bundle", async () => {
    vi.mocked(getBundle).mockResolvedValue(
      bundle({ stop_lines: { S1: ["485", "999"] }, headways: { "485": 600 } }),
    );
    serve({ stop: stop({ wheelchair_boarding: 2 }) });
    renderWithQuery(<StopDetail stopId="S1" />);
    expect(await screen.findByText("Sem acesso para cadeirantes")).toBeTruthy();
    expect(await screen.findByText("Sem dados ao vivo")).toBeTruthy();
    expect(await screen.findByText(/Nenhum ônibus se aproximando/)).toBeTruthy();
    expect(await screen.findByText("a cada ~10 min")).toBeTruthy();
    expect(screen.getByText("frequência não informada")).toBeTruthy();
    expect(screen.getByText("485").closest("a")?.getAttribute("href")).toBe("/lines/485");
    expect(screen.getByText(/Nenhuma linha conhecida nesta parada/)).toBeTruthy();
  });

  it("without any schedule source says so", async () => {
    serve();
    renderWithQuery(<StopDetail stopId="S1" />);
    expect(await screen.findByText("Sem horários previstos.")).toBeTruthy();
  });
});

describe("StopDetail — alerts", () => {
  it("creates an alert for the chosen line and threshold, then removes it", async () => {
    const fetchMock = serve({
      predictions: [prediction({ line_short_name: "711" })],
      arrivals: [arrival({ route_short_name: "239", arrival_seconds: NOW + 600 })],
      rules: [
        alertRule({ id: "old", line_short_name: "711", last_triggered_at: "2026-05-11T09:58:00Z" }),
        alertRule({ id: "other", stop_id: "S2" }),
      ],
    });
    renderWithQuery(<StopDetail stopId="S1" />);

    // Existing rule for this stop only, with its last trigger in BRT.
    expect(await screen.findByText("Avisado 06:58")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Remover alerta/ })).toHaveLength(1);

    const select = await screen.findByLabelText("Linha do alerta");
    await waitFor(() => expect((select as HTMLSelectElement).options).toHaveLength(2));
    fireEvent.change(select, { target: { value: "711" } });
    const threshold = screen.getByLabelText("Minutos de antecedência") as HTMLInputElement;
    fireEvent.change(threshold, { target: { value: "90" } });
    expect(threshold.value).toBe("60");
    fireEvent.change(threshold, { target: { value: "" } });
    expect(threshold.value).toBe("1");
    fireEvent.change(threshold, { target: { value: "7" } });

    fireEvent.click(screen.getByRole("button", { name: "Criar alerta" }));
    await waitFor(() => expect(screen.getByText("Aguardando")).toBeTruthy());
    expect(posted).toEqual([
      {
        device_id: "dev-1",
        line_short_name: "711",
        stop_id: "S1",
        threshold_minutes: 7,
      },
    ]);

    const rows = screen.getAllByRole("button", { name: "Remover alerta da linha 711" });
    expect(rows).toHaveLength(2);
    fireEvent.click(rows[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByText("Avisado 06:58")).toBeNull());
    const del = fetchMock.mock.calls.find((c) => c[0].method === "DELETE")?.[0];
    expect(new URL(del?.url ?? "").pathname).toBe("/alerts/rules/old");
  });

  it("shows the backend's reason when creation is rejected", async () => {
    serve({ predictions: [prediction()], createStatus: 400 });
    renderWithQuery(<StopDetail stopId="S1" />);
    const create = await screen.findByRole("button", { name: "Criar alerta" });
    fireEvent.click(create);
    const section = create.closest("div") as HTMLElement;
    expect(
      await within(section.parentElement as HTMLElement).findByText("Linha não passa aqui"),
    ).toBeTruthy();
  });
});
