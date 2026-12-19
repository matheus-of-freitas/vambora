import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/storage/bundle", () => ({ getBundle: vi.fn(async () => null) }));
vi.mock("@/shared/hooks/use-favorites", () => ({
  useFavorites: () => ({ hydrated: true, isFavoriteLine: () => true, toggleLine: vi.fn() }),
}));
vi.mock("@/shared/components/map/line-vehicles-map", () => ({
  LineVehiclesMap: ({
    vehicles,
    shape,
    routeColorHex,
  }: {
    vehicles: unknown[];
    shape: unknown;
    routeColorHex: string | null;
  }) => (
    <div data-testid="map">
      {`${vehicles.length} vehicles, shape=${shape ? "yes" : "no"}, color=${routeColorHex}`}
    </div>
  ),
}));

import { LineDetail } from "@/features/lines/line-detail";
import { json, mockFetch } from "../helpers/fetch";
import { lineRealtime, vehicle } from "../helpers/fixtures";
import { renderWithQuery } from "../helpers/render";

const serve = (realtime: () => Response, shape: () => Response = () => json({}, 404)) =>
  mockFetch((req) => (new URL(req.url).pathname.endsWith("/shape") ? shape() : realtime()));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LineDetail", () => {
  it("shows a skeleton while loading", () => {
    mockFetch(() => new Promise<Response>(() => {}));
    const { container } = renderWithQuery(<LineDetail shortName="485" />);
    expect(screen.getByRole("heading", { name: "485" })).toBeTruthy();
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("shows route names, live vehicles and the shape", async () => {
    serve(
      () => json(lineRealtime({ vehicles: [vehicle(), vehicle({ vehicle_id: "B2" })] })),
      () => json({ type: "FeatureCollection", features: [] }),
    );
    renderWithQuery(<LineDetail shortName="485" />);
    expect(await screen.findByText("Gávea – Centro")).toBeTruthy();
    expect(screen.getByText("Ao vivo")).toBeTruthy();
    expect(screen.getByText("2 ônibus")).toBeTruthy();
    expect(await screen.findByText("2 vehicles, shape=yes, color=FCC417")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remover dos favoritos" })).toBeTruthy();
  });

  it("shows schedule-only when there are no vehicles", async () => {
    const [route] = lineRealtime().routes;
    if (!route) throw new Error("fixture");
    serve(() => json(lineRealtime({ routes: [{ ...route, color: null }] })));
    renderWithQuery(<LineDetail shortName="485" />);
    expect(await screen.findByText("Apenas programado")).toBeTruthy();
    expect(screen.getByTestId("map").textContent).toBe("0 vehicles, shape=no, color=null");
  });

  it("labels a single vehicle", async () => {
    serve(() => json(lineRealtime({ vehicles: [vehicle()] })));
    renderWithQuery(<LineDetail shortName="485" />);
    const badge = await screen.findByText("Ao vivo");
    expect(within(badge.parentElement as HTMLElement).getByText("1 ônibus")).toBeTruthy();
  });

  it("shows not-found on 404", async () => {
    serve(() => json({ detail: "nope" }, 404));
    renderWithQuery(<LineDetail shortName="000" />);
    expect(await screen.findByText("Linha não encontrada no catálogo.")).toBeTruthy();
    expect(screen.queryByText("Apenas programado")).toBeNull();
  });

  it("shows an error when the line cannot be loaded (offline, no bundle)", async () => {
    serve(() => {
      throw new TypeError("offline");
    });
    renderWithQuery(<LineDetail shortName="485" />);
    expect(await screen.findByText("Não foi possível carregar a linha.")).toBeTruthy();
  });
});
