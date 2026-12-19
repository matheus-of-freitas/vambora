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
  await expect(page.getByText(/Toque no mapa/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar Casa" })).toBeDisabled();

  await page.getByTestId("place-picker-map").click({ position: { x: 200, y: 120 } });
  await page.getByRole("button", { name: "Salvar Casa" }).click();
  await expect(page.getByRole("button", { name: "Editar Casa" })).toBeVisible();
});
