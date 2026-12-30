import { describe, expect, test } from "bun:test";
import { readdirSync } from "fs";
import path from "path";
import { ADMIN_PAGES, isAdminPage, isScannerPath } from "@/utilities/scannerPaths";
import planes from "@/data/planes.json";

describe("addresses only bots ask for", () => {
  test("are recognised", () => {
    for (const pathname of [
      "/CMS/index.php", "/wp-login.php", "/wp-admin/", "/blog/wp-includes/x.js", "/wp", "/administrator/index.php",
      "/admin.php", "/.env", "/api/.git/config", "/phpmyadmin/", "/index.php/x", "/backup.sql",
    ]) {
      expect([pathname, isScannerPath(pathname)]).toEqual([pathname, true]);
    }
  });

  test("the site's own aren't", () => {
    for (const pathname of [
      "/", "/admin", "/admin/laskut/12/pdf", "/kalusto/varauskalenteri", "/kerho/historiaa", "/auth/kirjaudu",
      "/checklist-sw.js", "/checklist.webmanifest", "/robots.txt", "/sitemap.xml", "/.well-known/security.txt",
      ...planes.map((plane) => `/kalusto/${plane.registeration}`),
    ]) {
      expect([pathname, isScannerPath(pathname)]).toEqual([pathname, false]);
    }
  });
});

test("every admin page asks for a login, a made-up one doesn't", () => {
  const folders = readdirSync(path.resolve(import.meta.dir, "../../app/admin"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  expect([...ADMIN_PAGES].sort()).toEqual(folders.sort());
  expect(isAdminPage("/admin")).toBe(true);
  expect(isAdminPage("/admin/")).toBe(true);
  expect(isAdminPage("/admin/laskut/12")).toBe(true);
  expect(isAdminPage("/admin/login")).toBe(false);
});
