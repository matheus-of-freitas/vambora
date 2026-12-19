import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearBundle, getBundle, getBundleMeta, saveBundle } from "@/shared/storage/bundle";
import {
  addLineFavorite,
  addStopFavorite,
  getAllFavorites,
  removeLineFavorite,
  removeStopFavorite,
} from "@/shared/storage/favorites";
import { bundle } from "../helpers/fixtures";

describe("bundle storage (IndexedDB)", () => {
  afterEach(async () => {
    await clearBundle();
  });

  it("is empty initially", async () => {
    expect(await getBundle()).toBeNull();
    expect(await getBundleMeta()).toBeNull();
  });

  it("saves, reads back and clears the bundle", async () => {
    const b = bundle();
    await saveBundle(b);
    expect(await getBundle()).toEqual(b);
    expect(await getBundleMeta()).toEqual(b.meta);
    await clearBundle();
    expect(await getBundle()).toBeNull();
  });

  it("overwrites the single current bundle", async () => {
    await saveBundle(bundle());
    const next = bundle({ meta: { ...bundle().meta, version: "v3" } });
    await saveBundle(next);
    expect((await getBundleMeta())?.version).toBe("v3");
  });
});

describe("favorites storage (IndexedDB)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    for (const f of await getAllFavorites()) {
      if (f.kind === "line") await removeLineFavorite(f.short_name);
      else await removeStopFavorite(f.stop_id);
    }
  });

  it("adds lines and stops, newest first", async () => {
    vi.setSystemTime(new Date("2026-05-11T10:00:00Z"));
    await addLineFavorite("711");
    vi.setSystemTime(new Date("2026-05-11T11:00:00Z"));
    await addStopFavorite("S1", "Estácio");
    vi.setSystemTime(new Date("2026-05-11T12:00:00Z"));
    await addLineFavorite("239");

    expect(await getAllFavorites()).toEqual([
      { kind: "line", short_name: "239", added_at: "2026-05-11T12:00:00.000Z" },
      { kind: "stop", stop_id: "S1", name: "Estácio", added_at: "2026-05-11T11:00:00.000Z" },
      { kind: "line", short_name: "711", added_at: "2026-05-11T10:00:00.000Z" },
    ]);
  });

  it("re-adding is idempotent (keyed by kind+id) and removal deletes", async () => {
    vi.setSystemTime(new Date("2026-05-11T10:00:00Z"));
    await addLineFavorite("711");
    await addLineFavorite("711");
    await addStopFavorite("711", "a stop named like a line");
    expect(await getAllFavorites()).toHaveLength(2);

    await removeLineFavorite("711");
    expect((await getAllFavorites()).map((f) => f.kind)).toEqual(["stop"]);
    await removeStopFavorite("711");
    expect(await getAllFavorites()).toEqual([]);
  });
});
