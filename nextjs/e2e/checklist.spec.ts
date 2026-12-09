import { test, expect } from "./fixtures";

const tickNext = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: /^Kuittaa seuraava/ }).click();

test("the big button ticks the next line and the list moves on by itself", async ({ page }) => {
  await page.goto("/tarkistuslista");
  await expect(page.getByRole("heading", { level: 1, name: "C172N OH-CON" })).toBeVisible();
  await expect(page.getByText("ei hyväksytty käyttöön").first()).toBeVisible();

  // Only the current phase is shown
  const phase = page.getByRole("heading", { level: 2 });
  await expect(phase).toContainText("BEFORE START");
  await expect(page.getByRole("button", { name: /^ENGINE START/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Kuittaa seuraava: Preflight inspection/ })).toBeVisible();

  await tickNext(page);
  await expect(page.getByRole("button", { name: /^Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");
  await expect(phase).toContainText("1/8");
  await expect(page.getByRole("button", { name: /^Kuittaa seuraava: Seats, belts/ })).toBeVisible();

  // Undo, and a tap on the line itself, do the same as the button
  await page.getByRole("button", { name: "Kumoa edellinen" }).click();
  await expect(page.getByRole("button", { name: /^Preflight inspection/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /^Preflight inspection/ }).click();

  // Kept over a reload
  await page.reload();
  await expect(page.getByRole("button", { name: /^Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");

  // Finishing the phase shows the next one, with its first line next
  for (let i = 0; i < 7; i++) await tickNext(page);
  await expect(phase).toContainText("ENGINE START");
  await expect(page.getByRole("button", { name: /^Kuittaa seuraava: Mixture/ })).toBeVisible();

  // Back to the finished phase, and the list of all phases
  await page.getByRole("button", { name: "Edellinen vaihe" }).click();
  await expect(phase).toContainText("BEFORE START");
  await expect(phase).toContainText("✓ valmis");
  await phase.getByRole("button").click();
  await expect(page.getByRole("button", { name: /^AFTER START/ })).toBeVisible();
  await page.getByRole("button", { name: /^AFTER START/ }).click();
  await expect(phase).toContainText("AFTER START");

  // Reset needs a second tap
  await phase.getByRole("button").click();
  await page.getByRole("button", { name: "Nollaa tämä lista" }).click();
  await page.getByRole("button", { name: "Vahvista nollaus" }).click();
  await expect(phase).toContainText("BEFORE START");
  await expect(phase).toContainText("0/8");
});

test("the emergency list is one tap away and a finished emergency goes back to the list", async ({ page }) => {
  await page.goto("/tarkistuslista");
  await page.getByRole("button", { name: "Hätä" }).click();
  await page.getByRole("button", { name: /^SPIN/ }).click();
  await expect(page.getByText("FULL OPPOSITE, hold")).toBeVisible();
  for (let i = 0; i < 6; i++) await tickNext(page);
  await page.getByRole("button", { name: /^✓ Valmi/ }).click();
  await expect(page.getByRole("button", { name: /^SPIN/ })).toContainText("✓");
  await page.getByRole("button", { name: "Nopeudet" }).click();
  await expect(page.getByText("Vno / Vne")).toBeVisible();
  await expect(page.getByText("MTOM")).toBeVisible();
});

test("the checklist opens without a network once it has been loaded", async ({ page, context, browserErrors }) => {
  await page.goto("/tarkistuslista");
  await expect(page.getByText("Valmis offline-käyttöön ✓")).toBeVisible({ timeout: 20_000 });
  await tickNext(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "C172N OH-CON" })).toBeVisible();
  await expect(page.getByText("Ei verkkoyhteyttä – toimii silti")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Preflight inspection/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Hätä" }).click();
  await expect(page.getByRole("button", { name: /^ENGINE FIRE – START/ })).toBeVisible();
  await context.setOffline(false);

  // Chromium logs every request that can't go out while offline (the menu's
  // link prefetches, images); the checklist needs none of them
  const rest = browserErrors.filter((message) => !message.includes("ERR_INTERNET_DISCONNECTED"));
  browserErrors.splice(0, browserErrors.length, ...rest);
});
