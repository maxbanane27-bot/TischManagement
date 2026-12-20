---
name: tischmanagement-dev
description: How to develop, test, verify and deploy the TischManagement app (billiard/snooker table management for Patricks Rankweil) in /home/tom/TischManagement. Use this skill for ANY work in this repo - adding or changing features (tables, Abrechnung/checkout, tariffs, bonus points, Mitglieder, Clubs, Reservierungen, Tagesabschluss, Statistik, Verwaltung, floor layout), fixing bugs, writing migrations, running the app locally, taking UI screenshots, running tests, or deploying/updating it with docker compose - even if the request only names a page, a German UI term, or "the app".
---

# Working on TischManagement

A local, browser-based table management system for the pool and snooker tables at Patricks Rankweil (Austria).
Staff use it all evening at the bar counter, often on touch screens, so the bar for changes is: correct money,
German text, big touch targets, and nothing that can break a running evening.

## Stack and code map

Docker Compose: `app` (Node 20 + Fastify + TypeScript, serves API and built UI on :8080), `db` (PostgreSQL 16, volume `db-data`), `backup` (daily `pg_dump` into `./backups`).
npm workspaces: `server/` and `web/`.

| Need to change… | Look in |
|---|---|
| Prices, rounding, bonus math, business date | `server/src/pricing.ts` (pure, unit-tested in `pricing.test.ts`) |
| Start / switch / checkout / cancel logic | `server/src/sessions.ts` (transactions, row locks, receipt counter) |
| Main screen + session endpoints, receipt search | `server/src/routes/floor.ts` |
| Admin CRUD, `/api/config`, tariffs, layout, users, opening hours | `server/src/routes/admin.ts` |
| Reservations: tables or `places` (dart, gastro - reservation only, never in floor/tariffs/payment) | `server/src/routes/reservations.ts`, `web/src/pages/ReservationsPage.tsx`, kinds + pictures in `web/src/components/ReservationKinds.tsx` |
| Who cancelled (`staff` = names without login, required once any exist) | `cancellingStaff` in `server/src/sessions.ts`, `web/src/components/StaffChoice.tsx` |
| Birthday mails (prepared, no trigger yet), SMTP | `server/src/birthday.ts`, `server/src/mail.ts`, `server/src/routes/birthday.ts` |
| Members (photos, bonus adjust), clubs | `server/src/routes/members.ts` |
| Daily report, statistics/BI SQL | `server/src/routes/reports.ts` |
| Schema | `server/migrations/NNN_*.sql` (applied in order at startup by `db.ts`) |
| Default data for a fresh DB | `server/src/seed.ts`, defaults for settings in `server/src/settings.ts` |
| Opening hours / utilisation | `server/src/opening.ts` (seasons with a start date per year; a year without its own uses the latest earlier plan; + exception days), editor in `web/src/components/OpeningAdmin.tsx` |
| Live refresh between desks | `server/src/events.ts` (SSE `broadcast`) ↔ `web/src/lib/hooks.tsx` (`topicQueries`) |
| Floor plan, table graphics | `web/src/components/FloorPlan.tsx`, `TableGraphic.tsx` |
| Table side panel + dialogs | `web/src/components/TablePanel.tsx`, `CheckoutScreen.tsx` |
| Customer screen (login `FrontBildschirm`, `/kundenanzeige`) | `server/src/display.ts` (which desk's bill, in memory), `routes/display.ts`, `web/src/lib/customerDisplay.ts`, `pages/CustomerDisplayPage.tsx`, `.cd-*` in `index.css` |
| Receipts / printing | `web/src/components/Receipt.tsx`, `web/src/lib/print.ts` (iframe + 80 mm / A4 CSS) |
| Pages | `web/src/pages/*Page.tsx`, routes in `web/src/App.tsx` |
| Shared UI (Button, Modal, Stepper, ChoiceGrid, Toast…) | `web/src/components/ui.tsx` |

## Conventions (and why)

- **UI text is 100 % German** (Austrian usage: "Jänner", "Beleg", "Theke"). This includes error messages from the server, because they are shown to staff as toasts. English is fine in code, comments and docs.
- **Money is integer cents, gross (incl. VAT).** Never use floats for stored amounts. Format with `euro()` from `web/src/lib/format.ts`.
- **Times are `timestamptz`; display in Europe/Vienna** via the helpers in `format.ts`. The DB pool sets `timezone` so SQL `date_trunc`/`extract` work in local time. Reports group by `sessions.business_date` (sessions ending before `dayChangeHour` belong to the previous day), not by calendar date.
- **Receipt numbers must stay gap-free** (accounting). They come from the `counters` row inside the checkout transaction - never switch to a sequence.
- **Migrations are append-only.** Add `server/migrations/00N_description.sql`; never edit an applied one (production databases already ran it). Keep seed changes in `seed.ts`, which only runs on an empty DB.
- **Every mutating endpoint validates with zod via `parse()`** and throws `HttpError(status, 'German message')` for user errors; then calls `broadcast(...topics)` so other desks refresh. If you add a new query key on the web side, map it in `topicQueries` in `hooks.tsx`.
- **Roles:** `requireUser` (Theke + Admin) vs `requireAdmin` (Verwaltung, Statistik, bonus corrections, user management). `requireLogin` also lets the customer screen (role `display`) in - only for data any customer may see. The desk team must be able to run the evening without admin rights.
- **Touch first:** interactive elements ≥ 44 px high (`Button` sizes md+), no hover-only functions, keyboard shortcuts as a bonus (see README).
- **Charts** (Statistik): fixed categorical palette order, one measure per chart (metric toggle instead of dual axis), tooltip + "Tabelle" view on each chart. Load the `dataviz` skill before adding charts.
- **pg parameter types:** when the same `$n` is used in two contexts (e.g. a column and a `CASE`), cast it (`$3::timestamptz`), otherwise Postgres fails with "inconsistent types deduced for parameter".

## Development workflow

All helper scripts live in `.claude/skills/tischmanagement-dev/scripts/`. Set `TM_DEV_DIR` to the session scratchpad so logs and the puppeteer install don't land in the repo:

```bash
export TM_DEV_DIR=<scratchpad>/tm-dev
S=.claude/skills/tischmanagement-dev/scripts
$S/dev.sh up          # throwaway Postgres on 127.0.0.1:55440 + API with tsx watch on :8099 (also serves web/dist)
$S/dev.sh log         # server log; dev.sh restart / status / psql -c '...'
$S/dev.sh down        # stop server, delete the dev DB (do this when finished)
```

- The server **auto-reloads** on server changes (`tsx watch`). For UI changes either rebuild (`cd web && npx vite build`, then reload - the server serves `web/dist`) or run `npm run dev:web` (Vite on :5173, proxies `/api` to :8099).
- Logins on a fresh DB: `admin`/`admin`, `theke`/`theke`, `FrontBildschirm`/`front` (dev only, `DISPLAY_PASSWORD`).
- Need data for statistics/reports? `$S/dev.sh psql < $S/seed-history.sql` (dev DB only - it fabricates bookings).
- Realistic demo data (3 years, 7 clubs, ~25 members, ~150 guests/day, table switches, accessories, bonus, reservations; priced by the app's own `pricing.ts`, gap-free receipts, ~40 s on the Pi):
  `DATABASE_URL=postgres://tisch:tisch@127.0.0.1:55440/tisch TZ=Europe/Vienna npx tsx $S/seed-demo.ts [--wipe] [--years 3] [--guests 150] [--seed 42]`.
  Refuses if bookings exist unless `--wipe` (which deletes bookings, reservations, members, clubs). Never point it at production.

## Verifying a change - do all that apply before saying it works

1. **Type-check & unit tests:** `cd server && npx tsc --noEmit -p .` · `cd web && npx tsc --noEmit -p .` · `npm test` (root). Add a test to `pricing.test.ts` / `opening.test.ts` whenever you touch money, rounding, bonus or opening-hours logic.
2. **API run-through:** `$S/smoke.sh` - logs in as both roles and walks start → cue limit → table switch → interim → checkout with bonus → free cancel → reports → stats → role checks. Extend it when you add an endpoint that matters for the evening.
3. **Look at the UI:** `$S/dev.sh shot <path> <out.png> [w h] [actions…]`, then open the PNG with the Read tool. It prints `PAGEERROR`/`CONSOLE` lines - treat any as a bug. Examples:
   ```bash
   $S/dev.sh shot / $TM_DEV_DIR/floor.png 1920 1080                       # main screen
   $S/dev.sh shot / $TM_DEV_DIR/panel.png 1920 1080 type:16 key:Enter      # open table 16 (type number + Enter)
   $S/dev.sh shot / $TM_DEV_DIR/checkout.png 1920 1080 type:16 key:Enter key:a   # checkout of a running table
   $S/dev.sh shot /statistik $TM_DEV_DIR/stats.png 1600 900
   $S/dev.sh shot / $TM_DEV_DIR/layout.png 1600 900 "text:button|Layout bearbeiten"
   $S/dev.sh shot /reservierungen $TM_DEV_DIR/res.png 1280 800 "scroll:.card.overflow-auto|600"   # scroll an inner scroll area
   ```
   Check the cashier's view at 1920×1080 and a tablet size (e.g. 1280×800). Look for overlapping text on table tiles, German text, and that numbers/minutes are readable.
4. **Docker** (when Dockerfile, compose, dependencies or startup changed): test in a throwaway project so production data is never touched:
   ```bash
   APP_PORT=8086 docker compose -p tisch-test up -d --build
   TM_URL=http://localhost:8086 TM_DB_CONTAINER=tisch-test-db-1 $S/smoke.sh
   docker compose -p tisch-test down -v       # always clean up, including the volume
   ```

## Deploying / updating production

Production is the default compose project in the repo root (needs `.env`, see `.env.example`):

```bash
docker compose up -d --build     # migrations run automatically at app start
docker compose logs -f app
```

Before rebuilding production, make sure a recent backup exists in `./backups` (or run `docker compose exec backup sh -c 'pg_dump -h db -U tisch -d tisch | gzip > /backups/manual-$(date +%F_%H%M).sql.gz'`). Restore steps are in the README. Ask the user before restarting production during opening hours - a restart interrupts the desks briefly (running table times are safe in the DB).

## Machine constraints (Raspberry Pi 5, arm64)

- **Disk is ~92 % full.** Reuse the local base images (`node:20-alpine`, `postgres:16-alpine`); after image builds run `docker builder prune -f`. Keep scratch files and puppeteer out of the repo. If space runs out, tell the user - they offered to free some up.
- **Other projects run on this Docker host** (ports 80, 5432, 6379, 8090, 55432 in use; containers like `swisssnooker-*`, `snookerscoreboard-*`). Never stop, remove or prune their containers, images or volumes - only touch `tisch-*` / `tischmanagement*` resources.
- Containers created by Docker write files as root unless a `user:` is set - that's why the backup service runs as `BACKUP_UID`.

## Known pitfalls (already hit once)

- Browsers allow 6 connections per server and keep left pages (with their `EventSource`) in the back/forward cache: close long-lived connections on `pagehide`, or the app hangs after ~7 page loads.
- `@fastify/static` must keep wildcard serving; with `wildcard: false` newly built asset files 404 until restart.
- Node 20's test runner does not expand `**` globs - test files live directly in `server/src/*.test.ts`.
- `tsx` without `watch` does not reload - `dev.sh` uses `tsx watch`.
- Every cancelled table booking carries a desk team name (`sessions.cancelled_by_staff_id`, required once `staff` has active names); cancelling a reservation asks for none; the daily printout lists them under "Stornierungen im Detail".
- Free cancellations must not consume a receipt number; paid ones (charged cancellation, checkout) do.
- `/api/config` is cached for 60 s in the UI (`useConfig`) and refreshed by the `config` SSE topic - broadcast it after admin changes.

## Domain notes

- Table switch = new `session_segments` row; each segment billed at its own table's tariff, rounding minutes charged at the last table's rate. Category change re-prices all segments of the session.
- Bonus: categories with `earns_bonus` earn `pointsPerHour` for paid minutes (+ `pointsPerSession`); `redeemThresholdPoints` buys `redeemMinutes` free minutes, deducted at the session's average price per minute.
- Utilisation % = played minutes / (opening minutes × tables) from `opening.ts`.
- Open items: card terminal integration (payments table + "Karte" confirm step exist), Austrian RKSV signature requirement for receipts (flagged to the user, not implemented).
