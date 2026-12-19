import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OfflineBundle } from "@/shared/api/snapshot";

type Status = "checking" | "absent" | "stored" | "downloading" | "error";
const state = vi.hoisted(() => ({
  status: "checking" as Status,
  meta: null as OfflineBundle["meta"] | null,
  error: null as string | null,
  download: vi.fn(async () => {}),
}));

vi.mock("next/link", () => import("../helpers/next-link"));
vi.mock("@/shared/hooks/use-offline-bundle", () => ({ useOfflineBundle: () => state }));

import { OfflineClient } from "@/features/offline/offline-client";
import { bundle } from "../helpers/fixtures";

beforeEach(() => {
  state.status = "checking";
  state.meta = null;
  state.error = null;
  state.download.mockClear();
});

describe("OfflineClient", () => {
  it("shows a skeleton while checking", () => {
    const { container } = render(<OfflineClient />);
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a download when absent", () => {
    state.status = "absent";
    render(<OfflineClient />);
    expect(screen.getByText("Não baixado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Baixar dados para uso offline" }));
    expect(state.download).toHaveBeenCalledOnce();
  });

  it("shows stored bundle metadata in BRT", () => {
    state.status = "stored";
    state.meta = { ...bundle().meta, route_count: 700, stop_count: 9000 };
    render(<OfflineClient />);
    expect(screen.getByText("Salvo no dispositivo")).toBeTruthy();
    expect(screen.getByText("Versão v2")).toBeTruthy();
    // 03:00Z is 00:00 BRT.
    expect(screen.getByText(/Gerado em 16\/05\/2026,? 00:00/)).toBeTruthy();
    expect(screen.getByText("700 linhas · 9000 paradas")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Atualizar pacote" })).toBeTruthy();
  });

  it("disables the button while downloading", () => {
    state.status = "downloading";
    render(<OfflineClient />);
    const btn = screen.getByRole("button", { name: "Baixando..." }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("shows the error", () => {
    state.status = "error";
    state.error = "Falha ao baixar o pacote. Verifique a conexão.";
    render(<OfflineClient />);
    expect(screen.getByText("Falha ao baixar o pacote. Verifique a conexão.")).toBeTruthy();
    expect(screen.queryByText("Não baixado")).toBeNull();
  });
});
