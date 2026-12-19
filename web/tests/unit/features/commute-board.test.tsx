import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const favorites = vi.hoisted(() => ({ lines: new Set<string>(), toggleLine: vi.fn() }));

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/components/map/place-picker-map", () => ({
  PlacePickerMap: ({
    value,
    fallbackCenter,
    focus,
    onPick,
  }: {
    value: { lat: number; lon: number } | null;
    fallbackCenter: { lat: number; lon: number };
    focus?: { lat: number; lon: number } | null;
    onPick: (lat: number, lon: number) => void;
  }) => (
    <div
      data-testid="picker"
      data-center={`${fallbackCenter.lat},${fallbackCenter.lon}`}
      data-focus={focus ? `${focus.lat},${focus.lon}` : ""}
    >
      {value ? `pin ${value.lat},${value.lon}` : "no pin"}
      <button type="button" onClick={() => onPick(-22.9133, -43.205)}>
        pick
      </button>
    </div>
  ),
}));
vi.mock("@/shared/hooks/use-favorites", () => ({
  useFavorites: () => ({
    favorites: [],
    hydrated: true,
    isFavoriteLine: (s: string) => favorites.lines.has(s),
    isFavoriteStop: () => false,
    toggleLine: favorites.toggleLine,
    toggleStop: vi.fn(),
  }),
}));

import { CommuteBoard } from "@/features/commute/commute-board";
import type { DirectLine } from "@/shared/api/direct-lines";
import type { ScheduledArrival } from "@/shared/api/stop-arrivals";
import type { ArrivalPrediction } from "@/shared/api/stop-predictions";
import { json, mockFetch } from "../helpers/fetch";
import { arrival, directLine, prediction, stop } from "../helpers/fixtures";
import { renderWithQuery } from "../helpers/render";

const STORAGE_KEY = "vambora:places:v1";
const CASA = { label: "Casa", lat: -22.9133, lon: -43.205 };
const UERJ = { lat: -22.9116, lon: -43.2365 };

interface Backend {
  places: unknown[];
  direct: DirectLine[] | "error";
  predictions: Record<string, ArrivalPrediction[]>;
  arrivals: Record<string, ScheduledArrival[]>;
}

const serve = (backend: Partial<Backend> = {}) => {
  const b: Backend = { places: [], direct: [], predictions: {}, arrivals: {}, ...backend };
  return mockFetch((req) => {
    const url = new URL(req.url);
    if (url.pathname === "/places/search") return json(b.places);
    if (url.pathname === "/trips/direct") {
      return b.direct === "error" ? json({ detail: "boom" }, 500) : json(b.direct);
    }
    const m = url.pathname.match(/^\/stops\/([^/]+)\/(predictions|arrivals)$/);
    if (m?.[1] && m[2] === "predictions") return json(b.predictions[m[1]] ?? []);
    if (m?.[1] && m[2] === "arrivals") return json(b.arrivals[m[1]] ?? []);
    return json({ detail: "unexpected" }, 404);
  });
};

const directQueries = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls
    .map((c) => new URL(c[0].url))
    .filter((u) => u.pathname === "/trips/direct")
    .map((u) => ({
      from: [Number(u.searchParams.get("from_lat")), Number(u.searchParams.get("from_lon"))],
      to: [Number(u.searchParams.get("to_lat")), Number(u.searchParams.get("to_lon"))],
      radius: u.searchParams.get("radius_m"),
    }));

const saveCasa = () => window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ casa: CASA }));

const setBrtTime = (hhmm: string) =>
  // BRT = UTC-3, so 07:00 BRT is 10:00Z.
  vi.setSystemTime(new Date(`2026-05-11T${hhmm}:00-03:00`));

beforeEach(() => {
  window.localStorage.clear();
  favorites.lines = new Set();
  vi.useFakeTimers({ toFake: ["Date"] });
  setBrtTime("07:00");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("CommuteBoard — places", () => {
  it("first visit opens the Casa editor and asks to set home", async () => {
    const fetchMock = serve();
    renderWithQuery(<CommuteBoard />);

    expect(await screen.findByText(/marcar a sua casa/)).toBeTruthy();
    expect(screen.getByText(/Defina sua casa no mapa/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
    const save = screen.getByRole("button", { name: "Salvar Casa" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    // Centered on UERJ while there's no home yet.
    expect(screen.getByTestId("picker").dataset.center).toBe(`${UERJ.lat},${UERJ.lon}`);
    expect(screen.getByRole("button", { name: "Definir Casa" })).toBeTruthy();
    expect(directQueries(fetchMock)).toEqual([]);
  });

  it("picking and saving Casa persists it and loads the Ida options", async () => {
    const fetchMock = serve({ direct: [directLine()] });
    renderWithQuery(<CommuteBoard />);

    fireEvent.click(await screen.findByRole("button", { name: "pick" }));
    expect(screen.getByText("pin -22.9133,-43.205")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Salvar Casa" }));

    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      casa: CASA,
    });
    expect(screen.queryByTestId("picker")).toBeNull();
    expect(screen.getByRole("button", { name: "Editar Casa" })).toBeTruthy();
    expect(await screen.findByTestId("commute-line-711")).toBeTruthy();
    expect(directQueries(fetchMock)).toEqual([
      { from: [CASA.lat, CASA.lon], to: [UERJ.lat, UERJ.lon], radius: "400" },
    ]);
  });

  it("searching an address pins the result, flies the map there and saves it", async () => {
    const place = {
      label: "Rua Haddock Lobo, 10",
      detail: "Estácio · Rio de Janeiro",
      latitude: -22.9133,
      longitude: -43.205,
    };
    const fetchMock = serve({ places: [place], direct: [directLine()] });
    renderWithQuery(<CommuteBoard />);

    fireEvent.change(await screen.findByRole("searchbox", { name: "Endereço" }), {
      target: { value: "haddock lobo 10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    fireEvent.click(await screen.findByRole("button", { name: /Rua Haddock Lobo, 10/ }));

    expect(screen.getByText("pin -22.9133,-43.205")).toBeTruthy();
    expect(screen.getByTestId("picker").dataset.focus).toBe("-22.9133,-43.205");
    expect(screen.getByText(/Confira o pino no mapa/)).toBeTruthy();
    const search = fetchMock.mock.calls
      .map((c) => new URL(c[0].url))
      .find((u) => u.pathname === "/places/search");
    expect(search?.searchParams.get("q")).toBe("haddock lobo 10");

    // Adjusting by hand drops the "check the pin" hint.
    fireEvent.click(screen.getByRole("button", { name: "pick" }));
    expect(screen.queryByText(/Confira o pino no mapa/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Salvar Casa" }));
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      casa: CASA,
    });
  });

  it("an existing Casa skips the editor; Editar opens it with Cancelar", async () => {
    saveCasa();
    serve();
    renderWithQuery(<CommuteBoard />);
    await screen.findByText(/Nenhuma linha direta/);
    expect(screen.queryByTestId("picker")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Editar Casa" }));
    expect(screen.getByText(`pin ${CASA.lat},${CASA.lon}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("picker")).toBeNull();

    // UERJ editor falls back to centering on Casa; toggling closes it.
    fireEvent.click(screen.getByRole("button", { name: "Editar UERJ" }));
    expect(screen.getByText(/marcar a UERJ/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Editar UERJ" }));
    expect(screen.queryByTestId("picker")).toBeNull();
  });
});

describe("CommuteBoard — direction", () => {
  it("defaults to Ida in the morning and swaps from/to on Volta", async () => {
    saveCasa();
    const fetchMock = serve();
    renderWithQuery(<CommuteBoard />);
    await screen.findByText(/Nenhuma linha direta/);

    const ida = screen.getByRole("tab", { name: /Ida/ });
    const volta = screen.getByRole("tab", { name: /Volta/ });
    expect(ida.getAttribute("aria-selected")).toBe("true");
    expect(volta.getAttribute("aria-selected")).toBe("false");

    fireEvent.click(volta);
    expect(volta.getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(directQueries(fetchMock)).toHaveLength(2));
    expect(directQueries(fetchMock)).toEqual([
      { from: [CASA.lat, CASA.lon], to: [UERJ.lat, UERJ.lon], radius: "400" },
      { from: [UERJ.lat, UERJ.lon], to: [CASA.lat, CASA.lon], radius: "400" },
    ]);

    // Back to Ida is served from cache: no new request.
    fireEvent.click(ida);
    expect(ida.getAttribute("aria-selected")).toBe("true");
    expect(directQueries(fetchMock)).toHaveLength(2);
  });

  it("defaults to Volta from noon", async () => {
    setBrtTime("18:30");
    saveCasa();
    const fetchMock = serve();
    renderWithQuery(<CommuteBoard />);
    await screen.findByText(/Nenhuma linha direta/);
    expect(screen.getByRole("tab", { name: /Volta/ }).getAttribute("aria-selected")).toBe("true");
    expect(directQueries(fetchMock)[0]?.from).toEqual([UERJ.lat, UERJ.lon]);
  });
});

describe("CommuteBoard — line cards", () => {
  const B1 = stop({ stop_id: "B1", name: "Estácio" });
  const B2 = stop({ stop_id: "B2", name: "Haddock Lobo" });
  const B3 = stop({ stop_id: "B3", name: "Praça Saens Peña" });
  const options = [
    directLine({ route_id: "R239", short_name: "239", board_stop: B2, door_to_door_seconds: 800 }),
    directLine({ route_id: "R711", short_name: "711", board_stop: B1, door_to_door_seconds: 900 }),
    directLine({
      route_id: "R456",
      short_name: "456",
      board_stop: B3,
      door_to_door_seconds: 500,
      color: null,
      headsign: null,
      long_name: "Méier – Copacabana",
    }),
  ];

  it("shows live ETAs for the line, else schedule, else nothing; favorites first", async () => {
    saveCasa();
    favorites.lines = new Set(["711"]);
    const now = 7 * 3600;
    serve({
      direct: options,
      predictions: {
        B1: [
          prediction({ line_short_name: "711", eta_minutes: 4, vehicle_id: "a" }),
          prediction({ line_short_name: "239", eta_minutes: 2, vehicle_id: "b" }),
          prediction({ line_short_name: "711", eta_minutes: 9, vehicle_id: "c" }),
        ],
        B2: [prediction({ line_short_name: "711", eta_minutes: 1 })],
      },
      arrivals: {
        B2: [
          arrival({
            route_short_name: "239",
            arrival_seconds: now - 120,
            arrival_time: "06:58:00",
          }),
          arrival({ route_short_name: "711", arrival_seconds: now + 60, arrival_time: "07:01:00" }),
          arrival({
            route_short_name: "239",
            arrival_seconds: now + 600,
            arrival_time: "07:10:00",
          }),
          arrival({
            route_short_name: "239",
            arrival_seconds: now + 7200,
            arrival_time: "09:00:00",
          }),
        ],
      },
    });
    renderWithQuery(<CommuteBoard />);

    const card711 = await screen.findByTestId("commute-line-711");
    const cards = screen.getAllByTestId(/^commute-line-/).map((el) => el.dataset.testid);
    // Pinned 711 first, then fastest door-to-door (456: 500s, 239: 800s).
    expect(cards).toEqual(["commute-line-711", "commute-line-456", "commute-line-239"]);

    expect(within(card711).getByText("Fixada")).toBeTruthy();
    expect(await within(card711).findByText("4 min · 9 min")).toBeTruthy();
    expect(within(card711).getByText("Ao vivo")).toBeTruthy();
    expect(
      within(card711)
        .getByText(/Estácio/)
        .getAttribute("href"),
    ).toBe("/stops/B1");
    expect(within(card711).getByText("711").getAttribute("href")).toBe("/lines/711");
    expect(within(card711).getByText(/desça em UERJ Portão \(1\.5 km\)/)).toBeTruthy();
    expect(within(card711).getByText(/~\s*10\s*min de ônibus/)).toBeTruthy();

    const card239 = screen.getByTestId("commute-line-239");
    expect(await within(card239).findByText("Programado")).toBeTruthy();
    expect(within(card239).getByText("10 min · 09:00")).toBeTruthy();
    expect(within(card239).queryByText("Ao vivo")).toBeNull();
    expect(within(card239).queryByText("Fixada")).toBeNull();

    const card456 = screen.getByTestId("commute-line-456");
    expect(within(card456).getByText("Méier – Copacabana")).toBeTruthy();
    await waitFor(() =>
      expect(within(card456).getByText("Sem ônibus previstos agora.")).toBeTruthy(),
    );
  });

  it("the star toggles the line favorite", async () => {
    saveCasa();
    serve({ direct: [options[1] ?? directLine()] });
    renderWithQuery(<CommuteBoard />);
    const card = await screen.findByTestId("commute-line-711");
    fireEvent.click(within(card).getByRole("button", { name: "Adicionar aos favoritos" }));
    expect(favorites.toggleLine).toHaveBeenCalledWith("711");
  });

  it("caps the list at 6 with a show-more toggle", async () => {
    saveCasa();
    const many = Array.from({ length: 8 }, (_, i) =>
      directLine({ route_id: `R${i}`, short_name: `L${i}`, door_to_door_seconds: 100 * i }),
    );
    serve({ direct: many });
    renderWithQuery(<CommuteBoard />);
    await screen.findByTestId("commute-line-L0");
    expect(screen.getAllByTestId(/^commute-line-/)).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar mais 2 linhas" }));
    expect(screen.getAllByTestId(/^commute-line-/)).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar menos" }));
    expect(screen.getAllByTestId(/^commute-line-/)).toHaveLength(6);
  });

  it("shows an error when the direct-lines query fails", async () => {
    saveCasa();
    serve({ direct: "error" });
    renderWithQuery(<CommuteBoard />);
    expect(await screen.findByText(/Não foi possível buscar as linhas/)).toBeTruthy();
  });

  it("shows a skeleton while loading", async () => {
    saveCasa();
    mockFetch(() => new Promise<Response>(() => {}));
    const { container } = renderWithQuery(<CommuteBoard />);
    await waitFor(() => expect(container.querySelector(".h-40.animate-pulse")).not.toBeNull());
  });
});
