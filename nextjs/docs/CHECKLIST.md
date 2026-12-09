# Checklist (`/tarkistuslista`)

A phone-friendly checklist for the club's aircraft that works without a network. The first content is the C172N OH-CON list from the paper draft of 2026-12-08 (normal and emergency procedures, speeds and limits).

## Status: a draft

The paper list says "ei hyväksytty käyttöön" and its source is the C172N POH 1978, with the supplements (part 9) unchecked. The page therefore:

- is behind `FEATURE_PAGES_IN_REVIEW` (on in dev, a 404 in production), like `/kerho/historiaa`;
- shows the draft text in a yellow label at the top and at the end, from `statusText` in the data;
- is `noindex`, has no link in the menu and is not in the sitemap.

When the club approves the list: set `status` to `"approved"` and change `statusText` in `data/checklists/oh-con.json`, bump `revision`, drop the flag check in `app/tarkistuslista/page.tsx`, and decide on a menu link and a sitemap entry.

## Content

`data/checklists/oh-con.json`, typed by `Checklist` in `utilities/checklist.ts`. Every phase has `entries`: `{ item, response }` is a tickable line, `{ divider }` a divider such as LINE UP, `{ heading }` a bold line without a response. The text is the paper list's word for word; change it only from a new approved version.

- Change any text → bump `revision`: ticks saved in people's browsers under the old revision are dropped, so nobody carries a tick over to a line that now says something else.
- A line's tick id is `<phase id>:<position in entries>`, so adding or moving lines also needs a new `revision`.
- `tests/unit/checklist.test.ts` fixes the number of phases and items (13 normal, 15 emergency; 84 and 92 lines). Update it when the list changes on purpose.

## How it works

- `components/checklist/ChecklistApp.tsx` is one client component. It covers the whole screen (`fixed inset-0`) so the site's menu and footer stay out of a cockpit view. Ticks are kept in `localStorage` (`salko-checklist:oh-con`, through `hooks/useLocalStorage.ts`, with a fallback in memory when storage is blocked); the theme in `salko-checklist:theme`.
- The normal list opens the first unfinished phase and moves on when one is completed; the emergency list opens only what you tap. "Nollaa" clears one list and needs a second tap.
- "Näyttö päällä" asks for a screen wake lock where the browser has one.

## Offline

- `public/checklist-sw.js` is registered with the scope `/tarkistuslista` only. The page is served network first (the saved copy when the network fails or takes over 4 s); `/_next/static/` files saved copy first. A 404 for the page (flag switched off) deletes the saved copy.
- `components/checklist/offlineCache.ts` registers the worker and saves the page and the static files the first visit loaded (they were fetched before the worker took control), and removes files of earlier deployments. The status line says when it is done ("Valmis offline-käyttöön ✓"). So: open the page once with a connection, and it opens without one afterwards.
- `public/checklist.webmanifest` lets the page be installed on a phone's home screen as its own app (`standalone`, scope `/tarkistuslista`). The site's own `app/manifest.ts` is unchanged.
- The page itself is server-rendered (the root layout reads the session), so a visit with a connection always gets the current version; offline gets the last one seen.

## Tests

`tests/unit/checklist.test.ts` (data and the tick logic) and `e2e/checklist.spec.ts` (ticking, hand-over to the next phase, reset, emergency list, reload offline with `context.setOffline`). Offline behaviour needs a production build to check by hand: `bun run build`, copy `public` and `.next/static` into `.next/standalone` as in `playwright.config.ts`, run it, open the page, stop the server and reload.
