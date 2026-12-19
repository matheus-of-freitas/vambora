import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddressSearch } from "@/features/commute/address-search";
import { json, mockFetch, requestUrl } from "../helpers/fetch";

const HADDOCK = {
  label: "Rua Haddock Lobo, 10",
  detail: "Estácio · Rio de Janeiro",
  latitude: -22.9133,
  longitude: -43.205,
};
const PRACA = { label: "Praça Saens Peña", detail: "", latitude: -22.9246, longitude: -43.2326 };

afterEach(() => {
  vi.unstubAllGlobals();
});

const type = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "Endereço" }), { target: { value } });
const buscar = () => screen.getByRole("button", { name: /Buscar/ }) as HTMLButtonElement;

describe("AddressSearch", () => {
  it("needs 3+ characters before it can search", () => {
    const fetchMock = mockFetch();
    render(<AddressSearch onPick={vi.fn()} />);
    expect(buscar().disabled).toBe(true);
    type("  ab ");
    expect(buscar().disabled).toBe(true);
    fireEvent.submit(buscar().closest("form") as HTMLFormElement);
    expect(fetchMock).not.toHaveBeenCalled();
    type("rua");
    expect(buscar().disabled).toBe(false);
  });

  it("searches on submit, lists results, and picking one reports it and closes the list", async () => {
    const fetchMock = mockFetch(() => json([HADDOCK, PRACA]));
    const onPick = vi.fn();
    render(<AddressSearch onPick={onPick} />);

    type("  haddock lobo 10 ");
    fireEvent.click(buscar());
    expect(screen.getByRole("button", { name: "Buscando…" })).toBeTruthy();

    const list = await screen.findByRole("list", { name: "Resultados da busca" });
    expect(list.textContent).toContain("Estácio · Rio de Janeiro");
    expect(list.textContent).toContain("Praça Saens Peña");
    expect(requestUrl(fetchMock).pathname).toBe("/places/search");
    expect(requestUrl(fetchMock).searchParams.get("q")).toBe("haddock lobo 10");

    fireEvent.click(screen.getByRole("button", { name: /Rua Haddock Lobo, 10/ }));
    expect(onPick).toHaveBeenCalledWith(HADDOCK);
    expect(screen.queryByRole("list")).toBeNull();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("Rua Haddock Lobo, 10");
  });

  it("says so when nothing matches", async () => {
    mockFetch(() => json([]));
    render(<AddressSearch onPick={vi.fn()} />);
    type("rua inexistente");
    fireEvent.click(buscar());
    expect(await screen.findByText(/Nenhum endereço encontrado/)).toBeTruthy();
  });

  it("shows an error and suggests the map when the search fails", async () => {
    mockFetch(() => json({ detail: "upstream unavailable: geocoder failed" }, 503));
    render(<AddressSearch onPick={vi.fn()} />);
    type("rua haddock lobo");
    fireEvent.click(buscar());
    expect((await screen.findByRole("alert")).textContent).toMatch(/marque no mapa/);
  });

  it.each([
    ["result", () => json([HADDOCK])],
    ["error", () => json({ detail: "boom" }, 503)],
  ])("ignores a stale %s from an older search", async (_kind, staleResponse) => {
    let release: (() => void) | undefined;
    mockFetch(async (req) => {
      if (new URL(req.url).searchParams.get("q") === "haddock lobo") {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return staleResponse();
      }
      return json([PRACA]);
    });
    render(<AddressSearch onPick={vi.fn()} />);
    const form = () => screen.getByRole("searchbox").closest("form") as HTMLFormElement;

    type("haddock lobo");
    fireEvent.submit(form());
    await vi.waitFor(() => expect(release).toBeDefined());
    type("saens pena");
    fireEvent.submit(form());
    expect(await screen.findByRole("button", { name: /Praça Saens Peña/ })).toBeTruthy();

    await act(async () => release?.());
    expect(screen.queryByRole("button", { name: /Rua Haddock Lobo/ })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: /Praça Saens Peña/ })).toBeTruthy();
  });
});
