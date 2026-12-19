import { expect, test } from "@playwright/test";

// Fixture "casa": the Passeio bus terminus (Centro), served directly from UERJ
// by line 239. Needs the local backend with the GTFS catalog imported.
const CASA = { label: "Casa", lat: -22.91239, lon: -43.17652 };

test("commute board lists direct lines from UERJ with next buses", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.addInitScript((casa) => {
    window.localStorage.setItem("vambora:places:v1", JSON.stringify({ casa }));
  }, CASA);

  await page.goto("/commute");
  await page.getByRole("tab", { name: /Volta/ }).click();

  const card = page.getByTestId("commute-line-239");
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText("Embarque em");
  await expect(card).toContainText(/Ao vivo|Programado|Sem ônibus previstos/);

  await page.waitForTimeout(1500);
  await page.screenshot({ path: "tests/e2e/commute.png", fullPage: true });
});

test("first visit asks to set home on the map", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("/commute");
  await expect(page.getByText(/toque no mapa/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar Casa" })).toBeDisabled();

  await page.getByTestId("place-picker-map").click({ position: { x: 200, y: 120 } });
  await page.getByRole("button", { name: "Salvar Casa" }).click();
  await expect(page.getByRole("button", { name: "Editar Casa" })).toBeVisible();
});

test("typing an address pins it on the map and saves Casa", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  // Stub the geocoder in the browser: CI must not call OpenStreetMap.
  const searches: string[] = [];
  await page.route("**/places/search?*", async (route) => {
    searches.push(new URL(route.request().url()).searchParams.get("q") ?? "");
    await route.fulfill({
      json: [
        {
          label: "Terminal Passeio",
          detail: "Centro · Rio de Janeiro",
          latitude: CASA.lat,
          longitude: CASA.lon,
        },
      ],
    });
  });

  await page.goto("/commute");
  await page.getByRole("searchbox", { name: "Endereço" }).fill("terminal passeio");
  await page.getByRole("searchbox", { name: "Endereço" }).press("Enter");
  await page.getByRole("button", { name: /Terminal Passeio/ }).click();
  await expect(page.getByText(/Confira o pino no mapa/)).toBeVisible();
  expect(searches).toEqual(["terminal passeio"]);

  await page.waitForTimeout(1200); // let the map finish flying for the screenshot
  await page.screenshot({ path: "tests/e2e/commute-search.png" });

  await page.getByRole("button", { name: "Salvar Casa" }).click();
  const saved = await page.evaluate(() => window.localStorage.getItem("vambora:places:v1"));
  expect(JSON.parse(saved ?? "{}").casa).toMatchObject({ lat: CASA.lat, lon: CASA.lon });

  await page.getByRole("tab", { name: /Volta/ }).click();
  await expect(page.getByTestId("commute-line-239")).toBeVisible({ timeout: 30_000 });
});
