import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Favorite } from "@/shared/storage/favorites";

const state = vi.hoisted(() => ({ favorites: [] as Favorite[], hydrated: false }));

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/hooks/use-favorites", () => ({
  useFavorites: () => ({ favorites: state.favorites, hydrated: state.hydrated }),
}));

import { FavoritesList } from "@/features/favorites/favorites-list";

beforeEach(() => {
  state.favorites = [];
  state.hydrated = false;
});

describe("FavoritesList", () => {
  it("shows skeletons until hydrated", () => {
    const { container } = render(<FavoritesList />);
    expect(container.querySelectorAll(".animate-pulse")).toHaveLength(2);
    expect(screen.queryByText("Nenhum favorito ainda")).toBeNull();
  });

  it("shows the empty state", () => {
    state.hydrated = true;
    render(<FavoritesList />);
    expect(screen.getByText("Nenhum favorito ainda")).toBeTruthy();
  });

  it("groups lines and stops", () => {
    state.hydrated = true;
    state.favorites = [
      { kind: "line", short_name: "711", added_at: "2026-05-11T15:00:00Z" },
      { kind: "stop", stop_id: "S1", name: "Estácio", added_at: "2026-05-10T15:00:00Z" },
    ];
    render(<FavoritesList />);
    expect(screen.getByRole("heading", { name: "Linhas" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Paradas" })).toBeTruthy();
    expect(screen.getByTestId("fav-line-711").getAttribute("href")).toBe("/lines/711");
    expect(screen.getByText("Salvo em 11/05/2026")).toBeTruthy();
    expect(screen.getByText("Estácio")).toBeTruthy();
    expect(screen.getByText("S1 · Salvo em 10/05/2026")).toBeTruthy();
  });

  it("omits empty groups and tolerates a bad date", () => {
    state.hydrated = true;
    state.favorites = [{ kind: "line", short_name: "239", added_at: "not-a-date" }];
    render(<FavoritesList />);
    expect(screen.queryByRole("heading", { name: "Paradas" })).toBeNull();
    expect(screen.getByText("Salvo em not-a-date")).toBeTruthy();
  });
});
