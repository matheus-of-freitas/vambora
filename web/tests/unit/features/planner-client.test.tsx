import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/components/map/trip-plan-map", () => ({
  TripPlanMap: ({ itinerary }: { itinerary: { duration_s: number } | null }) => (
    <div data-testid="map">{itinerary ? `showing ${itinerary.duration_s}s` : "empty"}</div>
  ),
}));

import { PlannerClient } from "@/features/planner/planner-client";
import { json, mockFetch } from "../helpers/fetch";
import { connection, itinerary, leg } from "../helpers/fixtures";
import { renderWithQuery } from "../helpers/render";

afterEach(() => {
  vi.unstubAllGlobals();
});

const planButton = () => screen.getByRole("button", { name: "Planejar" }) as HTMLButtonElement;

describe("PlannerClient", () => {
  it("starts idle with an empty map", () => {
    const fetchMock = mockFetch();
    renderWithQuery(<PlannerClient />);
    expect(screen.getByTestId("map").textContent).toBe("empty");
    expect(planButton().disabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks identical origin and destination", () => {
    mockFetch();
    renderWithQuery(<PlannerClient />);
    fireEvent.change(screen.getByLabelText("Destino"), { target: { value: "copacabana" } });
    expect(planButton().disabled).toBe(true);
    expect(screen.getByText("Escolha origem e destino diferentes.")).toBeTruthy();
  });

  it("plans, lists itineraries and switches between them", async () => {
    const fetchMock = mockFetch(() =>
      json([
        itinerary({
          duration_s: 1800,
          transfers: 1,
          legs: [
            leg({ mode: "WALK", duration_s: 300 }),
            leg({ mode: "BUS", route_short_name: "474", duration_s: 1200 }),
            leg({ mode: "SUBWAY", route_short_name: null, route_long_name: "Linha 1" }),
            leg({ mode: "FERRY", route_short_name: null, route_long_name: null }),
          ],
          connections: [connection({ kind: "OK", wait_minutes: 5 })],
        }),
        itinerary({
          duration_s: 3600,
          transfers: 2,
          connections: [
            connection({ kind: "TIGHT", wait_minutes: 1, from_route: null }),
            connection({ kind: "INTERLINE", to_route: null }),
          ],
        }),
        itinerary({ duration_s: 4500 }),
      ]),
    );
    renderWithQuery(<PlannerClient />);
    fireEvent.change(screen.getByLabelText("Origem"), { target: { value: "maracana" } });
    fireEvent.change(screen.getByLabelText("Destino"), { target: { value: "barra" } });
    fireEvent.click(planButton());

    expect(screen.getByRole("button", { name: "Planejando..." })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "30 min" })).toBeTruthy();
    const body = (await fetchMock.mock.calls[0]?.[0].json()) as Record<string, unknown>;
    expect(body).toEqual({
      origin: { lat: -22.9121, lon: -43.2302 },
      destination: { lat: -22.999, lon: -43.365 },
      depart_at: null,
      max_itineraries: 3,
    });

    // First itinerary: 07:00 → 07:30 BRT, legs and an OK connection.
    expect(screen.getByTestId("map").textContent).toBe("showing 1800s");
    expect(screen.getByText("07:00 → 07:30")).toBeTruthy();
    expect(screen.getByText("1 baldeação")).toBeTruthy();
    expect(screen.getByText("A pé")).toBeTruthy();
    expect(screen.getByText("Ônibus 474")).toBeTruthy();
    expect(screen.getByText("SUBWAY Linha 1")).toBeTruthy();
    expect(screen.getByText("FERRY FERRY")).toBeTruthy();
    expect(screen.getByText("474 → SV · espera 5 min")).toBeTruthy();
    expect(screen.queryByText("Conexão apertada")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    expect(screen.getByTestId("map").textContent).toBe("showing 3600s");
    expect(screen.getByText("2 baldeações")).toBeTruthy();
    expect(screen.getByText("Conexão apertada")).toBeTruthy();
    expect(screen.getByText("? → SV · espera 1 min — apertada")).toBeTruthy();
    expect(screen.getByText("474 → ? · mesma viagem (sem troca)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "1 h 15 min" }));
    expect(screen.getByText("Sem baldeação")).toBeTruthy();
    expect(screen.queryByText("Baldeações")).toBeNull();
  });

  it("shows the empty result", async () => {
    mockFetch(() => json([]));
    renderWithQuery(<PlannerClient />);
    fireEvent.click(planButton());
    expect(await screen.findByText(/Nenhuma rota de transporte público/)).toBeTruthy();
  });

  it("shows an error when planning fails", async () => {
    mockFetch(() => json({ detail: "OTP down" }, 502));
    renderWithQuery(<PlannerClient />);
    fireEvent.click(planButton());
    await waitFor(() =>
      expect(screen.getByText("Não foi possível planejar a viagem.")).toBeTruthy(),
    );
  });
});
