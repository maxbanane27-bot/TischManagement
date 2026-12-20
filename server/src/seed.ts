import crypto from 'node:crypto';
import { one, q, tx } from './db.js';
import { hashPassword } from './auth.js';
import { DEFAULT_SETTINGS } from './settings.js';

/** Fills an empty database with a sensible starting configuration. Everything can be changed in the admin area. */
export async function seedIfEmpty(): Promise<void> {
  const existing = await one<{ n: number }>('SELECT count(*)::int AS n FROM users');
  if (existing && existing.n > 0) return;

  await tx(async (c) => {
    const adminPw = process.env.ADMIN_PASSWORD || 'admin';
    const thekePw = process.env.THEKE_PASSWORD || 'theke';
    await c.query(`INSERT INTO users (username, display_name, password_hash, role) VALUES ($1,$2,$3,'admin'), ($4,$5,$6,'desk')`, [
      'admin', 'Administrator', hashPassword(adminPw),
      'theke', 'Theke', hashPassword(thekePw),
    ]);

    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await c.query('INSERT INTO settings (key, value) VALUES ($1, $2)', [key, JSON.stringify(value)]);
    }

    const rooms = await c.query(`INSERT INTO rooms (name, sort_order) VALUES ('Raum 1', 1), ('Raum 2', 2) RETURNING id`);
    const [room1, room2] = rooms.rows.map((r) => r.id as number);

    const types = await c.query(`INSERT INTO table_types (name, kind, sort_order) VALUES ('Pool', 'pool', 1), ('Snooker', 'snooker', 2) RETURNING id`);
    const [pool, snooker] = types.rows.map((r) => r.id as number);

    const cats = await c.query(
      `INSERT INTO customer_categories (name, description, earns_bonus, is_default, color, sort_order) VALUES
        ('Gast', 'Laufkundschaft', false, true, '#64748b', 1),
        ('Stammkunde', 'Registrierte Stammkunden', true, false, '#0ea5e9', 2),
        ('Clubmitglied', 'Mitglieder eines Billard-Clubs', true, false, '#16a34a', 3),
        ('Jugend', 'Schüler, Studenten, Lehrlinge', false, false, '#d97706', 4)
       RETURNING id`,
    );
    const [gast, stamm, club, jugend] = cats.rows.map((r) => r.id as number);

    // Example prices per hour in cents - please adjust in "Verwaltung > Tarife"
    const tariffs: [number, number, number][] = [
      [gast, pool, 1000], [stamm, pool, 900], [club, pool, 800], [jugend, pool, 700],
      [gast, snooker, 1400], [stamm, snooker, 1260], [club, snooker, 1100], [jugend, snooker, 1000],
    ];
    for (const [cat, type, price] of tariffs) {
      await c.query('INSERT INTO tariffs VALUES ($1, $2, $3)', [cat, type, price]);
    }

    await c.query(`INSERT INTO accessories (name, price_cents, is_cue, sort_order) VALUES
      ('Standard-Queue', 0, true, 1),
      ('Premium-Queue', 300, true, 2),
      ('Billard-Handschuh', 200, false, 3)`);

    await c.query(`INSERT INTO cancel_reasons (label, sort_order) VALUES
      ('Tisch beschädigt / verschmutzt', 1),
      ('Kunde hat es sich anders überlegt', 2),
      ('Falscher Tisch gestartet', 3),
      ('Bedienfehler', 4),
      ('Sonstiges', 5)`);

    // Layout of room 1 roughly follows the previous system; room 2 holds the remaining pool tables.
    const t: [number, number, number, number, number, number][] = [
      // number, room, type, x%, y%, rotation
      [199, room1, snooker, 13, 13, 0], [188, room1, snooker, 13, 37, 0], [177, room1, snooker, 13, 61, 0], [166, room1, snooker, 13, 85, 0],
      [16, room1, pool, 35, 12, 0], [15, room1, pool, 35, 30, 0], [14, room1, pool, 35, 48, 0],
      [13, room1, pool, 55, 12, 0], [12, room1, pool, 55, 30, 0], [11, room1, pool, 55, 62, 90],
      [6, room1, pool, 78, 10, 0], [5, room1, pool, 78, 26, 0], [4, room1, pool, 78, 42, 0],
      [3, room1, pool, 78, 58, 0], [2, room1, pool, 78, 74, 0], [1, room1, pool, 78, 90, 0],
      [21, room2, pool, 14, 28, 0], [22, room2, pool, 32, 28, 0], [23, room2, pool, 50, 28, 0], [24, room2, pool, 68, 28, 0], [25, room2, pool, 86, 28, 0],
      [26, room2, pool, 14, 70, 0], [27, room2, pool, 32, 70, 0], [28, room2, pool, 50, 70, 0], [29, room2, pool, 68, 70, 0], [30, room2, pool, 86, 70, 0],
    ];
    for (const [number, room, type, x, y, rot] of t) {
      await c.query(
        'INSERT INTO billiard_tables (number, room_id, table_type_id, pos_x, pos_y, rotation) VALUES ($1,$2,$3,$4,$5,$6)',
        [number, room, type, x, y, rot],
      );
    }

    // Opening hours as published on patricks.at (seasonal); later years use this plan until they get their own
    const seasons: [string, string, [string, string][]][] = [
      ['Herbst / Winter', '2026-09-01', [['17:00', '00:00'], ['17:00', '00:00'], ['17:00', '00:00'], ['17:00', '00:00'], ['17:00', '01:00'], ['13:00', '01:00'], ['13:00', '22:00']]],
      ['Frühling', '2026-04-01', [['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '01:00'], ['13:00', '01:00'], ['13:00', '22:00']]],
      ['Sommer', '2026-06-01', [['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '00:00'], ['18:00', '01:00'], ['18:00', '01:00'], ['18:00', '22:00']]],
    ];
    for (const [name, startsOn, hours] of seasons) {
      const s = await c.query('INSERT INTO opening_seasons (name, starts_on) VALUES ($1,$2) RETURNING id', [name, startsOn]);
      for (let wd = 1; wd <= 7; wd++) {
        const [open, close] = hours[wd - 1];
        await c.query('INSERT INTO opening_hours (season_id, weekday, open_time, close_time) VALUES ($1,$2,$3,$4)', [s.rows[0].id, wd, open, close]);
      }
    }
    await c.query(`INSERT INTO opening_exceptions (day, open_time, close_time, closed, note) VALUES
      ('2026-12-24', '13:00', '16:00', false, 'Heiligabend'),
      ('2026-12-25', '17:00', '01:00', false, 'Christtag'),
      ('2026-12-26', '13:00', '01:00', false, 'Stefanitag'),
      ('2026-12-27', '13:00', '01:00', false, NULL),
      ('2026-12-28', '17:00', '01:00', false, NULL),
      ('2026-12-29', '17:00', '01:00', false, NULL),
      ('2026-12-30', '17:00', '01:00', false, NULL),
      ('2026-12-31', NULL, NULL, true, 'Silvester - geschlossen'),
      ('2027-01-01', '17:00', '00:00', false, 'Neujahr')`);
  });
  console.log('Datenbank mit Startdaten befüllt (Benutzer: admin / theke).');
}

/** Login for the customer-facing front screen; also added to databases created before this role existed. */
export async function ensureDisplayUser(): Promise<void> {
  const existing = await one(`SELECT 1 FROM users WHERE role = 'display' OR lower(username) = 'frontbildschirm'`);
  if (existing) return;
  // no well-known default: without DISPLAY_PASSWORD nobody can log in until an administrator sets a password
  const password = process.env.DISPLAY_PASSWORD;
  await q(`INSERT INTO users (username, display_name, password_hash, role) VALUES ('FrontBildschirm', 'Kundenbildschirm', $1, 'display')`, [
    hashPassword(password || crypto.randomBytes(24).toString('hex')),
  ]);
  console.log(
    password
      ? 'Benutzer "FrontBildschirm" angelegt (Passwort aus DISPLAY_PASSWORD).'
      : 'Benutzer "FrontBildschirm" angelegt - bitte unter Verwaltung > Benutzer ein Passwort vergeben.',
  );
}
