import { test, expect } from "./fixtures";

test("the checklist ticks off lines, remembers them and hands over to the next phase", async ({ page }) => {
  await page.goto("/tarkistuslista");
  await expect(page.getByRole("heading", { level: 1, name: "C172N OH-CON" })).toBeVisible();
  await expect(page.getByText("ei hyväksytty käyttöön").first()).toBeVisible();

  // The first phase is open, the second is not
  const first = page.getByRole("button", { name: /^BEFORE START/ });
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: /Preflight inspection/ }).click();
  await expect(page.getByRole("button", { name: /Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");
  await expect(first).toContainText("1/8");

  // Kept over a reload
  await page.reload();
  await expect(page.getByRole("button", { name: /Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");

  // Finishing the phase opens ENGINE START
  for (const name of [
    /Seats, belts, harnesses/,
    /^Doors/,
    /^Brakes/,
    /Circuit breakers/,
    /Fuel selector/,
    /Avionics, electrics/,
    /^Beacon/,
  ]) {
    await page.getByRole("button", { name }).click();
  }
  await expect(page.getByRole("button", { name: /^BEFORE START/ })).toContainText("✓");
  await expect(page.getByRole("button", { name: /^ENGINE START/ })).toHaveAttribute("aria-expanded", "true");

  // Reset needs a second tap
  await page.getByRole("button", { name: "Nollaa" }).click();
  await page.getByRole("button", { name: "Vahvista nollaus" }).click();
  await expect(page.getByRole("button", { name: /^BEFORE START/ })).toContainText("0/8");
});

test("the emergency list and the speeds are one tap away", async ({ page }) => {
  await page.goto("/tarkistuslista");
  await page.getByRole("button", { name: "Hätä" }).click();
  await page.getByRole("button", { name: /^SPIN/ }).click();
  await expect(page.getByText("FULL OPPOSITE, hold")).toBeVisible();
  await page.getByRole("button", { name: "Nopeudet" }).click();
  await expect(page.getByText("Vno / Vne")).toBeVisible();
  await expect(page.getByText("MTOM")).toBeVisible();
});

test("the checklist opens without a network once it has been loaded", async ({ page, context, browserErrors }) => {
  await page.goto("/tarkistuslista");
  await expect(page.getByText("Valmis offline-käyttöön ✓")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /Preflight inspection/ }).click();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "C172N OH-CON" })).toBeVisible();
  await expect(page.getByText("Ei verkkoyhteyttä – toimii silti")).toBeVisible();
  await expect(page.getByRole("button", { name: /Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Hätä" }).click();
  await expect(page.getByRole("button", { name: /^ENGINE FIRE – START/ })).toBeVisible();
  await context.setOffline(false);

  // Chromium logs every request that can't go out while offline (the menu's
  // link prefetches, images); the checklist needs none of them
  const rest = browserErrors.filter((message) => !message.includes("ERR_INTERNET_DISCONNECTED"));
  browserErrors.splice(0, browserErrors.length, ...rest);
});
