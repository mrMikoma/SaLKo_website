import { test, expect } from "./fixtures";
import planes from "@/data/planes.json";

const publicPages = [
  "/",
  "/kerho",
  "/kerho/hallit",
  "/kerho/hinnasto",
  "/kerho/historiaa",
  "/kerho/historiaa/lennokkikerho",
  "/kerho/jasenyys",
  "/kerho/kentta",
  "/kalusto",
  "/kalusto/varauskalenteri",
  "/koulutus",
  "/esittelylennot",
  "/yhteystiedot",
  "/tiedotteet",
  "/tarkistuslista",
  ...planes.map((plane) => `/kalusto/${plane.registeration}`),
];

for (const path of publicPages) {
  test(`${path} renders`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  });
}

for (const path of ["/jasenalue/profiili", "/jasenalue/matkapaivakirja", "/admin"]) {
  test(`${path} sends anonymous visitors to the login on the front page`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(`/?paluu=${encodeURIComponent(path)}`);
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Kirjaudu jäsenalueelle" })).toBeVisible();
  });
}

test("addresses only bots ask for get a bare 404, not a page or the login", async ({ request }) => {
  for (const path of ["/CMS/index.php", "/wp-login.php", "/wp-admin/", "/.env", "/administrator", "/admin/login"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    // Next first takes a slash off the end of an address
    if (path.endsWith("/")) expect(response.status()).toBe(308);
    else expect([path, response.status(), await response.text()]).toEqual([path, 404, "404"]);
  }
});

test("the login isn't counted in the statistics", async ({ request, baseURL }) => {
  const login = await request.post("/api/umami/api/send", {
    headers: { referer: `${baseURL}/?paluu=%2Fadmin` },
    data: { type: "event", payload: { url: "/" } },
  });
  expect([login.status(), await login.json()]).toEqual([200, {}]);
});

test("/api/health answers ok when the database does", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toEqual({ status: "ok" });
});

test("login dialog opens from the navbar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Jäsenalue" }).click();
  await expect(
    page.getByRole("heading", { name: "Kirjaudu jäsenalueelle" })
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Sähköposti" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Salasana" })).toBeVisible();
});

test("the Kerho menu leads to the club's pages", async ({ page }) => {
  for (const [label, path] of [
    ["Hallit", "/kerho/hallit"],
    ["Historiaa", "/kerho/historiaa"],
    ["Lennokkikerhon historiaa", "/kerho/historiaa/lennokkikerho"],
    ["Tiedotteet", "/tiedotteet"],
  ]) {
    await page.goto("/");
    await page.getByRole("button", { name: "Kerho" }).click();
    await page.getByRole("menuitem", { name: label, exact: true }).click();
    await expect(page).toHaveURL(path);
  }
});
