@AGENTS.md

# nextjs/ — Next.js App Conventions

Read together with the root `CLAUDE.md`, which covers commands, architecture, the database, schema changes and testing. For design tokens, Tailwind utilities and component styling, use the `ui-guide` agent (`.claude/agents/ui-guide.md`).

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript 5 with `strict: false`, NextAuth v5 (beta), Tailwind CSS 4, Ant Design 6 and Headless UI, TanStack Query 5, Zod 4, Luxon, `pg`. The package manager is bun (`bun install`, `bun dev`, `bun run <script>`).

## Layout

```
app/          # routes; segments are Finnish (kalusto, jasenalue, kerho, …), api/ only for auth, METAR, Umami, booking .ics, health
components/   # one folder per feature (bookings/, flightLogs/, admin/, profile/, …), shared ones at the top
utilities/    # server actions ("use server" files) and helpers; db.ts, roles.ts, definitions.ts
hooks/        # client hooks, e.g. useBookings (TanStack Query)
providers/    # Session, Query, Navbar and Umami providers used in app/layout.tsx
schemas/      # Zod schemas (bookings, flight logs); login/user schemas are in utilities/
types/        # shared types, next-auth.d.ts augments the session user
data/         # static JSON content (planes, prices, contacts, history, airfields)
e2e/          # Playwright tests, see the root CLAUDE.md
proxy.ts      # route protection (Next 16's replacement for middleware.ts)
```

## Conventions

- **Imports** use the `@/` alias for everything under `nextjs/`.
- **File names** are mixed: older files are camelCase (`navbar.tsx`, `bookingModal.tsx`) and newer folders use PascalCase (`flightLogs/FlightLogForm.tsx`, `admin/users/`). Follow the folder you are in.
- **Server Components by default.** Add `"use client"` only for hooks, event handlers, browser APIs or client-only libraries (Ant Design interactive components, TanStack Query).
- **Server actions** live in `utilities/*.ts` files that start with `"use server"`. Each one:
  1. gets the session with `auth()` from `@/auth`, and checks `hasPermission(session.user.roles, "PERMISSION_NAME")` from `@/utilities/roles` before touching the database (`PERMISSIONS` lists every permission);
  2. validates input with Zod;
  3. queries with `pool` from `@/utilities/db`, always parameterized (`$1`, `$2`, …);
  4. calls `revalidatePath()` for pages that show the changed data;
  5. returns `ActionResult<T>` from `utilities/actionResult.ts`, `{ status: "success", result } | { status: "error", error }`. Error messages are user-facing and in Finnish; log details with the module's logger, `log.error("Saving X failed", { err: error, xId })` (`utilities/logger.ts`, `docs/LOGGING.md`): IDs only, no personal data.
- **Access control:** `proxy.ts` sends anonymous visitors from `/jasenalue/*` and `/admin/*` to the front page as `/?paluu=<path>`, which opens the login (`utilities/loginPrompt.ts`, `components/auth/loginDialog.tsx`) and leads them back after logging in. It keeps `/admin/*` to admins, except the flight log, billing and price list sections, which treasurers can also open (`canOpenAdminPath()` in `utilities/roles.ts`). Addresses only bots ask for (`/wp-admin`, `*.php`, made-up `/admin/…`) get a bare 404 (`utilities/scannerPaths.ts`: add a new `app/admin` folder there). Server action calls pass it, so an action can answer `SESSION_ENDED` (`utilities/errorText.ts`) and the page offers a login. That is only a UI guard. The server action check above is what protects data. Auth.js's own pages are the front page (`?error=`, `?callbackUrl=`) and `/auth/virhe` (`auth.ts`, `pages`).
- **Calling actions from the browser:** wrap each call in `callAction(() => action(…))` (`utilities/callAction.ts`). A call that throws (a lost connection, a page from before a deploy) then answers as `{ status: "error", error }` with a Finnish message instead of replacing the page with the error page and losing the form.
- **Forms** with a state call server actions through `useFormAction` (`hooks/useFormAction.ts`, which wraps `useActionState` and `callAction()`; see `components/profile/profileEditForm.tsx`).
- **Errors:** a page that fails shows `app/error.tsx`, or `app/admin/error.tsx` inside the admin layout; `app/not-found.tsx` and `app/admin/not-found.tsx` are the 404s. `utilities/errorText.ts` tells a lost connection and a page from before a deploy apart from other failures, with the Finnish text for each. `docs/UX_ERROR_PLAN.md` has the plan for the rest.
- **Client data** that needs caching or refetching goes through TanStack Query hooks in `hooks/` (see `useBookings.ts`).
- **Dates:** use Luxon. Postgres runs in UTC, so set `Europe/Helsinki` explicitly when you format times for people.
- **Images:** use `next/image` with the image's real aspect ratio in `width`/`height`, and give `fill` images a `sizes` prop. Next forwards the browser warnings for both to the dev server log.
- **Language:** UI text is Finnish. Code, identifiers outside routes, and comments are English.
- **Static content** (planes, contacts, history) is edited in `data/*.json`, not stored in the database. Prices are in the database, edited on `/admin/hinnasto` (`utilities/priceList.ts`).

## Gotchas

- `tsconfig.json` has `strict: false`, so the compiler won't catch missing null checks. `@typescript-eslint/no-explicit-any` is only a warning; use real types in new code.
- `pool` from `utilities/db.ts` is `null` when `DATABASE_CONNECTION_STRING` is unset or `CI` is set.
- `next-env.d.ts` and the managed block in `AGENTS.md` are written by `next dev`. `next-env.d.ts` is gitignored; `AGENTS.md` is committed as generated.
- After you edit a file, the hooks report ESLint errors in it, and at the end of the turn they report TypeScript errors (see "Claude Code Setup" in the root `CLAUDE.md`).

## More Docs

`docs/` has background on specific features: `BOOKINGS.md` (current booking calendar: club time, permissions, saving, export), `FLIGHT_LOG.md` (the flight log sync), `FLIGHT_LOG_SETUP.md` (connecting an environment to a Google Sheet, with the empty template `matkapaivakirja-pohja.xlsx`) and `FLIGHT_LOG_PLAN.md` (the plan for flight log, billing and stats), `UX_ERROR_PLAN.md` (what guests, members and admins see when something fails: findings and the PR plan), `INVOICES.md` (issuing and emailing bills, reference numbers, the member's view), `PRICE_LIST.md` (the price list in the database, `/admin/hinnasto`, and the pages that show it), `GO_LIVE.md` (the production release checklist, in stages), `SEO_PLAN.md` (search visibility: findings and phased plan; the `seo` skill has the per-page checklist and audit scripts), `MAIL_SETUP.md` (sending email from the club's Google Workspace account: DNS, the OAuth client, `MAIL_MODE`), `LOGGING.md` (the server logger: levels, JSON records, redaction), `BACKUP_PLAN.md` (off-site backups and handover) and `BACKUP_GITHUB.md` (the weekly copy of GitHub and the Terraform state; the nightly server copy is in `infra/ansible/roles/backup/README.md`), `AUTH_SETUP.md`, `GITHUB_SECRETS_SETUP.md` and `METAR_SETUP.md`, plus the historical `BOOKING_MODERNIZATION.md`, `BOOKING_PHASE2_IMPROVEMENTS.md` and `BOOKING_PHASE3_TODO.md`. They were written at different times, so check them against the code.
