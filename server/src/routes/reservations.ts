import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q, tx } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../events.js';
import { HttpError } from '../sessions.js';
import { calendarDay, idParam, optText, parse } from '../util.js';

const body = z
  .object({
    // exactly one of the two: a billiard table, or a place (dart board, table to sit at)
    tableId: z.number().int().positive().nullish(),
    placeId: z.number().int().positive().nullish(),
    customerName: z.string().trim().min(1, 'Name fehlt').max(120),
    phone: z.string().trim().max(40).nullish(),
    email: z.string({ required_error: 'E-Mail fehlt', invalid_type_error: 'E-Mail fehlt' }).trim().min(1, 'E-Mail fehlt').max(120).email('keine gültige E-Mail-Adresse'),
    memberId: z.number().int().positive().nullish(),
    /** store the email address with the member as well, if none (or an unusable one) is known there */
    saveEmailToMember: z.boolean().default(false),
    persons: z.number().int().min(1).max(50),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    notes: optText,
  })
  .refine((b) => !b.tableId !== !b.placeId, 'Bitte einen Tisch oder Platz wählen');

const seriesBody = z.object({
  everyWeeks: z.number().int().min(1).max(8),
  /** last possible day, at most one year after the first date */
  until: calendarDay,
  /** false: nothing is saved if a date is taken, the taken dates are returned; true: reserve the others */
  skipConflicts: z.boolean().default(false),
});

/** Places look like tables to the caller: number, type name and kind are filled either way. */
const RESERVATION_SELECT = `
  SELECT r.*, coalesce(bt.number, p.number) AS table_number, bt.room_id, coalesce(tt.kind, p.kind) AS kind,
         coalesce(tt.name, CASE p.kind WHEN 'dart' THEN 'Dart' ELSE 'Gastro' END) AS type_name,
         rs.every_weeks AS series_every_weeks,
         (SELECT count(*)::int FROM reservations f WHERE f.series_id = r.series_id AND f.starts_at >= r.starts_at AND f.status = 'booked') AS series_open,
         u.display_name AS created_by_name, st.name AS cancelled_by_name,
         CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name, m.email AS member_email
  FROM reservations r
  LEFT JOIN billiard_tables bt ON bt.id = r.table_id
  LEFT JOIN table_types tt ON tt.id = bt.table_type_id
  LEFT JOIN places p ON p.id = r.place_id
  LEFT JOIN members m ON m.id = r.member_id
  LEFT JOIN reservation_series rs ON rs.id = r.series_id
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN staff st ON st.id = r.cancelled_by_staff_id`;

interface Slot {
  tableId?: number | null;
  placeId?: number | null;
  startsAt: string | Date;
  endsAt: string | Date;
}

/** Never replaces a usable address of the member */
async function saveMemberEmail(b: z.infer<typeof body>) {
  if (!b.saveEmailToMember || !b.memberId) return;
  const row = await one(`UPDATE members SET email = $2 WHERE id = $1 AND coalesce(email, '') !~ '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$' RETURNING id`, [b.memberId, b.email]);
  if (row) broadcast('members');
}

async function assertBookable(s: Slot) {
  if (new Date(s.endsAt) <= new Date(s.startsAt)) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen');
  if (s.placeId && !(await one('SELECT 1 FROM places WHERE id = $1 AND active', [s.placeId]))) {
    throw new HttpError(409, 'Dieser Platz ist nicht mehr verfügbar – bitte einen anderen wählen');
  }
}

async function assertAvailable(s: Slot, exceptId?: number) {
  await assertBookable(s);
  const clash = await one<{ customer_name: string; starts_at: Date }>(
    `SELECT customer_name, starts_at FROM reservations
     WHERE (table_id = $1 OR place_id = $2) AND status = 'booked' AND starts_at < $4 AND ends_at > $3 AND id <> coalesce($5, -1) LIMIT 1`,
    [s.tableId ?? null, s.placeId ?? null, s.startsAt, s.endsAt, exceptId ?? null],
  );
  if (clash) {
    const t = new Date(clash.starts_at).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: process.env.TZ || 'Europe/Vienna' });
    throw new HttpError(409, `Der ${s.placeId ? 'Platz' : 'Tisch'} ist in diesem Zeitraum bereits reserviert (${clash.customer_name}, ${t} Uhr)`);
  }
}

export default async function reservationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireUser);

  app.get('/api/reservations', async (req) => {
    const f = parse(z.object({ from: z.string(), to: z.string(), includeCancelled: z.coerce.boolean().optional() }), req.query);
    return q(
      `${RESERVATION_SELECT}
       WHERE r.starts_at < $2 AND r.ends_at > $1 ${f.includeCancelled ? '' : `AND r.status IN ('booked', 'checked_in')`}
       ORDER BY r.starts_at, r.place_id NULLS FIRST, bt.number`,
      [f.from, f.to],
    );
  });

  /** Upcoming (not yet ended) reservations matching a name, member name or phone number */
  app.get('/api/reservations/search', async (req) => {
    const f = parse(z.object({ q: z.string().trim().min(1, 'Suchbegriff fehlt').max(100) }), req.query);
    const pattern = `%${f.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return q(
      `${RESERVATION_SELECT}
       WHERE r.ends_at > now() AND r.status IN ('booked', 'checked_in')
         AND (lower(r.customer_name) LIKE $1 OR lower(coalesce(m.first_name || ' ' || m.last_name, '')) LIKE $1 OR coalesce(r.phone, '') LIKE $1)
       ORDER BY r.starts_at, r.place_id NULLS FIRST, bt.number
       LIMIT 200`,
      [pattern],
    );
  });

  app.post('/api/reservations', async (req) => {
    const b = parse(body, req.body);
    await assertAvailable(b);
    const row = await one<{ id: number }>(
      `INSERT INTO reservations (table_id, place_id, customer_name, phone, member_id, persons, starts_at, ends_at, notes, created_by, email)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [b.tableId ?? null, b.placeId ?? null, b.customerName, b.phone || null, b.memberId ?? null, b.persons, b.startsAt, b.endsAt, b.notes ?? null, req.user!.id, b.email],
    );
    await saveMemberEmail(b);
    broadcast('reservations', 'floor');
    return { id: row!.id };
  });

  /** The same slot every n weeks. Weeks are added in local time, so 17:00 stays 17:00 when the clocks change. */
  app.post('/api/reservations/series', async (req) => {
    const b = parse(body, req.body);
    const s = parse(seriesBody, req.body);
    await assertBookable(b);
    const result = await tx(async (c) => {
      const dates = await q<{ starts_at: Date; ends_at: Date; taken_by: string | null }>(
        `SELECT d.starts_at, d.ends_at, clash.customer_name AS taken_by
         FROM (SELECT $1::timestamptz + make_interval(weeks => n * $3::int) AS starts_at, $2::timestamptz + make_interval(weeks => n * $3::int) AS ends_at
               FROM generate_series(0, 52 / $3::int) n) d
         LEFT JOIN LATERAL (
           SELECT customer_name FROM reservations r
           WHERE (r.table_id = $5 OR r.place_id = $6) AND r.status = 'booked' AND r.starts_at < d.ends_at AND r.ends_at > d.starts_at
           ORDER BY r.starts_at LIMIT 1
         ) clash ON true
         WHERE d.starts_at::date <= $4::date
         ORDER BY d.starts_at`,
        [b.startsAt, b.endsAt, s.everyWeeks, s.until, b.tableId ?? null, b.placeId ?? null],
        c,
      );
      if (dates.length < 2) throw new HttpError(400, 'Eine Serie braucht mindestens zwei Termine – bitte ein späteres Enddatum wählen');
      const conflicts = dates.filter((d) => d.taken_by !== null).map(({ starts_at, taken_by }) => ({ starts_at, taken_by }));
      const free = dates.filter((d) => d.taken_by === null);
      if (free.length === 0 || (conflicts.length > 0 && !s.skipConflicts)) return { saved: 0, free: free.length, conflicts };

      const series = await one<{ id: number }>('INSERT INTO reservation_series (every_weeks, created_by) VALUES ($1, $2) RETURNING id', [s.everyWeeks, req.user!.id], c);
      await q(
        `INSERT INTO reservations (table_id, place_id, customer_name, phone, member_id, persons, starts_at, ends_at, notes, created_by, email, series_id)
         SELECT $1, $2, $3, $4, $5, $6, d.starts_at, d.ends_at, $9, $10, $11, $12
         FROM unnest($7::timestamptz[], $8::timestamptz[]) AS d(starts_at, ends_at)`,
        [b.tableId ?? null, b.placeId ?? null, b.customerName, b.phone || null, b.memberId ?? null, b.persons, free.map((d) => d.starts_at), free.map((d) => d.ends_at), b.notes ?? null, req.user!.id, b.email, series!.id],
        c,
      );
      return { saved: free.length, free: free.length, conflicts };
    });
    if (result.saved > 0) {
      await saveMemberEmail(b);
      broadcast('reservations', 'floor');
    }
    return result;
  });

  /**
   * Change a date of a series and all later ones that are still open. Only what differs from the edited date is carried over
   * (a new day as a shift by the same number of days), so dates that were changed individually keep the rest.
   */
  app.put('/api/reservations/:id/following', async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(body, req.body);
    const { skipConflicts } = parse(z.object({ skipConflicts: z.boolean().default(false) }), req.body);
    await assertBookable(b);
    const result = await tx(async (c) => {
      const r = await one(`SELECT * FROM reservations WHERE id = $1 AND status = 'booked' AND series_id IS NOT NULL FOR UPDATE`, [id], c);
      if (!r) throw new HttpError(409, 'Dieser Serientermin ist nicht mehr offen');

      const changed: Record<string, unknown> = {};
      if (b.customerName !== r.customer_name || (b.memberId ?? null) !== r.member_id) Object.assign(changed, { customer_name: b.customerName, member_id: b.memberId ?? null });
      if ((b.phone || null) !== r.phone) changed.phone = b.phone || null;
      if (b.email !== r.email) changed.email = b.email;
      if (b.persons !== r.persons) changed.persons = b.persons;
      if ((b.notes || null) !== r.notes) changed.notes = b.notes || null;
      const moved = (b.tableId ?? null) !== r.table_id || (b.placeId ?? null) !== r.place_id;

      // date arithmetic in local time, so 17:00 stays 17:00 when the clocks change
      const dates = await q<{ id: number; table_id: number | null; place_id: number | null; starts_at: Date; ends_at: Date; taken_by: string | null }>(
        `WITH open AS (
           SELECT f.id, CASE WHEN $4 THEN $5::int ELSE f.table_id END AS table_id, CASE WHEN $4 THEN $6::int ELSE f.place_id END AS place_id,
                  (f.starts_at::date + ($2::timestamptz::date - r.starts_at::date)
                    + CASE WHEN $2::timestamptz::time <> r.starts_at::time THEN $2::timestamptz::time ELSE f.starts_at::time END)::timestamptz AS starts_at,
                  CASE WHEN $3::timestamptz - $2::timestamptz <> r.ends_at - r.starts_at THEN $3::timestamptz - $2::timestamptz ELSE f.ends_at - f.starts_at END AS duration
           FROM reservations r JOIN reservations f ON f.series_id = r.series_id AND f.starts_at >= r.starts_at AND f.status = 'booked'
           WHERE r.id = $1
         )
         SELECT d.id, d.table_id, d.place_id, d.starts_at, d.starts_at + d.duration AS ends_at, clash.customer_name AS taken_by
         FROM open d
         LEFT JOIN LATERAL (
           SELECT customer_name FROM reservations x
           WHERE (x.table_id = d.table_id OR x.place_id = d.place_id) AND x.status = 'booked' AND x.starts_at < d.starts_at + d.duration AND x.ends_at > d.starts_at
             AND x.id NOT IN (SELECT id FROM open)
           ORDER BY x.starts_at LIMIT 1
         ) clash ON true
         ORDER BY d.starts_at`,
        [id, b.startsAt, b.endsAt, moved, b.tableId ?? null, b.placeId ?? null],
        c,
      );
      const conflicts = dates.filter((d) => d.taken_by !== null).map(({ starts_at, taken_by }) => ({ starts_at, taken_by }));
      const free = dates.filter((d) => d.taken_by === null);
      if (free.length === 0 || (conflicts.length > 0 && !skipConflicts)) return { saved: 0, free: free.length, conflicts };

      const ids = free.map((d) => d.id);
      const columns = Object.keys(changed); // fixed names from above, never user input
      await q(
        `UPDATE reservations f SET table_id = d.table_id, place_id = d.place_id, starts_at = d.starts_at, ends_at = d.ends_at
                ${columns.map((name, i) => `, ${name} = $${i + 6}`).join('')}
         FROM unnest($1::int[], $2::int[], $3::int[], $4::timestamptz[], $5::timestamptz[]) AS d(id, table_id, place_id, starts_at, ends_at)
         WHERE f.id = d.id`,
        [ids, free.map((d) => d.table_id), free.map((d) => d.place_id), free.map((d) => d.starts_at), free.map((d) => d.ends_at), ...Object.values(changed)],
        c,
      );
      // dates of the series may now be in each other's way (e.g. moved by a week while a taken one stayed)
      const overlap = await one<{ starts_at: Date }>(
        `SELECT a.starts_at FROM reservations a
         JOIN reservations x ON x.id <> a.id AND x.status = 'booked' AND (x.table_id = a.table_id OR x.place_id = a.place_id) AND x.starts_at < a.ends_at AND x.ends_at > a.starts_at
         WHERE a.id = ANY($1) ORDER BY a.starts_at LIMIT 1`,
        [ids],
        c,
      );
      if (overlap) {
        const day = new Date(overlap.starts_at).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: process.env.TZ || 'Europe/Vienna' });
        throw new HttpError(409, `Termine der Serie würden sich am ${day} überschneiden – es wurde nichts geändert`);
      }
      return { saved: free.length, free: free.length, conflicts };
    });
    if (result.saved > 0) {
      await saveMemberEmail(b);
      broadcast('reservations', 'floor');
    }
    return result;
  });

  app.put('/api/reservations/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(body, req.body);
    await assertAvailable(b, id);
    await q(
      `UPDATE reservations SET table_id = $2, place_id = $3, customer_name = $4, phone = $5, member_id = $6, persons = $7, starts_at = $8, ends_at = $9, notes = $10, email = $11
       WHERE id = $1 AND status = 'booked'`,
      [id, b.tableId ?? null, b.placeId ?? null, b.customerName, b.phone || null, b.memberId ?? null, b.persons, b.startsAt, b.endsAt, b.notes ?? null, b.email],
    );
    await saveMemberEmail(b);
    broadcast('reservations', 'floor');
    return { id };
  });

  app.post('/api/reservations/:id/status', async (req) => {
    const { id } = parse(idParam, req.params);
    const { status, following } = parse(
      // following: cancel this date of a series and all later ones that are still open
      z.object({ status: z.enum(['booked', 'cancelled', 'no_show']), following: z.boolean().default(false) }).refine((v) => !v.following || v.status === 'cancelled', 'Nur beim Stornieren möglich'),
      req.body,
    );
    if (status === 'booked') {
      // the slot may have been given to somebody else in the meantime
      const r = await one('SELECT table_id, place_id, starts_at, ends_at FROM reservations WHERE id = $1', [id]);
      if (!r) throw new HttpError(404, 'Reservierung nicht gefunden');
      await assertAvailable({ tableId: r.table_id, placeId: r.place_id, startsAt: r.starts_at, endsAt: r.ends_at }, id);
    }
    // no name is asked for (unlike cancelled bookings of a table); an already cancelled reservation keeps its time and, from earlier, its name
    await q(
      `UPDATE reservations SET status = $2, cancelled_by_staff_id = NULL, cancelled_at = CASE WHEN $3 THEN now() END
       WHERE id = $1 AND status <> 'checked_in' AND NOT ($3 AND status = 'cancelled')`,
      [id, status, status === 'cancelled'],
    );
    if (following) {
      await q(
        `UPDATE reservations f SET status = 'cancelled', cancelled_by_staff_id = NULL, cancelled_at = now()
         FROM reservations r
         WHERE r.id = $1 AND f.series_id = r.series_id AND f.starts_at > r.starts_at AND f.status = 'booked'`,
        [id],
      );
    }
    broadcast('reservations', 'floor');
    return { id };
  });
}
