# TischManagement – Patricks Rankweil

Table management for the pool billiard and snooker tables at [Patricks Rankweil](https://www.patricks.at/).
It runs entirely on a local computer (Docker), is used in the browser, and the whole interface is in German.

## Features

| Area | What it does |
|---|---|
| **Tische** (main screen) | Top-view graphics of every pool/snooker table placed like the real room; one tab per room (mouse, keyboard, touch). Each table shows its number, *frei/belegt/reserviert*, and the running time in minutes. |
| Table actions | Start (guest or member with photo, customer category, persons, 0–4 free/premium cues), add accessories, interim bill (*Zwischenstand*), switch table (costs carry over, each table billed at its own rate), cancel with reason (*Storno*, free within a configurable time), last 3 bookings with receipt reprint. |
| **Abrechnung** | Full-screen payment summary for cashier and customer, bonus redemption, cash / card (card terminal confirmation step – ready for later terminal integration), customer display on its own screen. |
| **Kundenbildschirm** | Customer-facing screen (login `FrontBildschirm`): shows table, costs and bonus points while a desk has the payment open, then a thank-you, otherwise the current tariffs as a colourful promo page. |
| **Reservierungen** | Day timeline for pool, snooker, dart and *Gastro-Tische* (tables to sit at), chosen with picture buttons; upcoming table reservations appear on the main screen and can be checked in. Dart and Gastro places are for reservations only: no floor plan, tariff or payment. An email address is mandatory. A slot can be repeated every 1-4 weeks for up to a year (*Wiederholung*); dates already taken are listed before anything is saved, and a single date or all dates from one on can be changed or cancelled. |
| **Mitglieder / Clubs** | Members with photo (webcam or upload), email (filled in when reserving for a member), birthday, customer category, club, bonus point history; clubs with members and their points. |
| **Belege** | Search finished bookings and reprint receipts (80 mm thermal printer layout). |
| **Tagesabschluss** | Printable (A4) daily income statement with every booking in detail; after-midnight bookings count to the previous business day. |
| **Statistik** (admin) | KPIs vs. previous period, revenue/hours/bookings over time, year-by-year comparison, utilisation % per table (based on opening hours), weekday × hour heatmap, categories, clubs, top members, accessories, cancellation reasons. |
| **Verwaltung** (admin) | Rooms & tables, floor layout editor (drag, rotate, resize, move between rooms), tariffs (customer category × table type; "Überwachter Tarif" = cancellations get their own summary in the daily report), customer categories, accessories, number of dart and Gastro places, cancellation reasons, desk team (names to choose from when cancelling), bonus programme, opening hours per year (seasons and special days; a year without its own seasons uses the latest earlier ones), users, business & billing rules. |

Roles: **Administrator** (everything) and **Theke** (desk: start/stop tables, payments, reservations, members, receipts, daily statement), **Kundenbildschirm** (customer screen only, no access to anything else).

## Quick start

Requirements: Docker with the compose plugin (works on x86-64 and ARM, e.g. Raspberry Pi 5).

```bash
cp .env.example .env      # then edit: set JWT_SECRET, DB_PASSWORD, ADMIN_PASSWORD
docker compose up -d --build
```

Open <http://localhost:8080> – or `http://<IP of this computer>:8080` from other PCs/tablets in the local network.

First login (created on the first start only):

| User | Password | Role |
|---|---|---|
| `admin` | value of `ADMIN_PASSWORD` (default `admin`) | Administrator |
| `theke` | `theke` | Theke |
| `FrontBildschirm` | value of `DISPLAY_PASSWORD`; if empty, set one under *Verwaltung → Benutzer* | Kundenbildschirm |

**Change both passwords right away** (click the user name at the top right).

The first start creates the two rooms, 22 pool + 4 snooker tables (numbered like the old system), example tariffs,
customer categories, accessories, cancellation reasons and the opening hours published on patricks.at.
Everything is editable under **Verwaltung** – please check the **tariffs**, they are placeholders.

## Operation

- **Stop / start:** `docker compose stop` / `docker compose up -d`. Data lives in the Docker volume `db-data` and survives restarts and updates.
- **Update after code changes:** `docker compose up -d --build` (database migrations run automatically).
- **Backups:** the `backup` service writes a compressed SQL dump to `./backups` once a day (kept 60 days). Copy this folder to a USB stick or NAS regularly.
- **Restore a backup:**
  ```bash
  docker compose stop app
  gunzip -c backups/tisch-YYYY-MM-DD_HHMM.sql.gz | docker compose exec -T db psql -U tisch -d tisch -v ON_ERROR_STOP=1 \
    -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' -f -
  docker compose start app
  ```
- **Customer display, own device** (tablet, TV, mini PC): open the app there and log in as `FrontBildschirm`, then use the full-screen
  button at the bottom right. It stays logged in for a year and shows the bill opened last at any desk. The user is created
  automatically on the first start of a version that has it, also in existing databases.
- **Customer display, second monitor on the desk PC:** in the payment screen click *Kundenanzeige* and drag the window over. It shows only that desk's bills.
- **Receipt printer:** receipts use an 80 mm layout; select the thermal printer in the browser's print dialog
  (Chrome kiosk mode `--kiosk-printing` prints without the dialog).
- **Webcam for member photos** works on the PC where the app runs (`localhost`). Other devices in the network can upload a picture
  (tablets open their camera directly) – browsers only allow live webcam access over HTTPS or on localhost.

### Keyboard shortcuts (main screen)

| Key | Action |
|---|---|
| `Bild ↑` / `Bild ↓`, `Alt`+`1`/`2` | switch room |
| type a table number + `Enter` | open that table |
| `A` / `Z` / `W` / `Q` | checkout / interim bill / switch table / accessories (when a running table is open) |
| `Esc` | close |
| Layout editor | arrow keys move (with `Shift` faster), `R` rotates |

## Billing rules

- Prices are gross per hour per *customer category × table type*; time is billed per started billing increment
  (default: per minute, configurable together with a minimum time).
- Table switches create segments; each segment is billed at its table's rate, rounding minutes go to the last table.
- Bonus: members whose category collects points earn *points per hour played* (+ optional points per visit).
  Every *N* points can be redeemed at checkout for free table minutes (deducted at the session's average rate per minute).
- Receipt numbers are gap-free.

## Architecture

```
browser (React, Vite, Tailwind, Recharts)  ──HTTP + Server-Sent Events──>  app container (Node 20, Fastify, TypeScript)
                                                                              │
                                                                              └── db container (PostgreSQL 16, volume db-data)
```

- `server/` – REST API, pricing logic (`src/pricing.ts`, unit-tested), SQL migrations (`migrations/`), seed data.
- `web/` – single-page app; live updates via `/api/events` keep all open desks in sync.
- All money values are stored in cents; all times as `timestamptz`, displayed in Europe/Vienna.

### Development

```bash
npm install
docker run -d --name tisch-devdb -e POSTGRES_USER=tisch -e POSTGRES_PASSWORD=tisch -e POSTGRES_DB=tisch -p 127.0.0.1:55440:5432 postgres:16-alpine
DATABASE_URL=postgres://tisch:tisch@127.0.0.1:55440/tisch PORT=8099 JWT_SECRET=dev-secret-dev-secret npm run dev:server
npm run dev:web           # http://localhost:5173 (proxies /api to :8099)
npm test                  # pricing & opening-hours unit tests
```

## Open points

- **Birthday voucher mails:** prepared, not active. `POST /api/admin/birthday-mails/send` (admin) mails every active member whose birthday is
  today and who agreed to it (checkbox in the member form, stored with the date), at most once a year; `GET /api/admin/birthday-mails` lists them. Still needed: mail server (`SMTP_*`, `MAIL_FROM` in `.env`),
  wording, layout and voucher (placeholder text in `server/src/birthday.ts`), and a daily trigger.
- **Card terminal:** the payment screen has a confirmation step for card payments; the `payments` table is ready for a terminal integration.
- **Austrian cash register regulation (RKSV):** receipts from this system are not signed by a signature-creation unit.
  If payments are collected with it, either keep issuing the legally required receipt from the existing certified cash register,
  or add an RKSV signature service before going live.
