import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../events.js';
import { cancellingStaff, HttpError } from '../sessions.js';
import { idParam, optText, parse } from '../util.js';

const body = z
  .object({
    // exactly one of the two: a billiard table, or a place (dart board, table to sit at)
    tableId: z.number().int().positive().nullish(),
    placeId: z.number().int().positive().nullish(),
    customerName: z.string().trim().min(1, 'Name fehlt').max(120),
    phone: z.string().trim().max(40).nullish(),
    email: z.string({ required_error: 'E-Mail fehlt', invalid_type_error: 'E-Mail fehlt' }).trim().min(1, 'E-Mail fehlt').max(120).email('keine gültige E-Mail-Adresse'),
    memberId: z.number().int().positive().nullish(),
    persons: z.number().int().min(1).max(50),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    notes: optText,
  })
  .refine((b) => !b.tableId !== !b.placeId, 'Bitte einen Tisch oder Platz wählen');

/** Places look like tables to the caller: number, type name and kind are filled either way. */
const RESERVATION_SELECT = `
  SELECT r.*, coalesce(bt.number, p.number) AS table_number, bt.room_id, coalesce(tt.kind, p.kind) AS kind,
         coalesce(tt.name, CASE p.kind WHEN 'dart' THEN 'Dart' ELSE 'Gastro' END) AS type_name,
         u.display_name AS created_by_name, st.name AS cancelled_by_name,
         CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name
  FROM reservations r
  LEFT JOIN billiard_tables bt ON bt.id = r.table_id
  LEFT JOIN table_types tt ON tt.id = bt.table_type_id
  LEFT JOIN places p ON p.id = r.place_id
  LEFT JOIN members m ON m.id = r.member_id
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN staff st ON st.id = r.cancelled_by_staff_id`;

interface Slot {
  tableId?: number | null;
  placeId?: number | null;
  startsAt: string | Date;
  endsAt: string | Date;
}

async function assertAvailable(s: Slot, exceptId?: number) {
  if (new Date(s.endsAt) <= new Date(s.startsAt)) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen');
  if (s.placeId && !(await one('SELECT 1 FROM places WHERE id = $1 AND active', [s.placeId]))) {
    throw new HttpError(409, 'Dieser Platz ist nicht mehr verfügbar – bitte einen anderen wählen');
  }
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
    broadcast('reservations', 'floor');
    return { id: row!.id };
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
    broadcast('reservations', 'floor');
    return { id };
  });

  app.post('/api/reservations/:id/status', async (req) => {
    const { id } = parse(idParam, req.params);
    const { status, staffId } = parse(
      z.object({ status: z.enum(['booked', 'cancelled', 'no_show']), staffId: z.number().int().positive().nullish() }),
      req.body,
    );
    const cancelled = status === 'cancelled';
    const cancelledBy = cancelled ? await cancellingStaff(staffId) : null;
    if (status === 'booked') {
      // the slot may have been given to somebody else in the meantime
      const r = await one('SELECT table_id, place_id, starts_at, ends_at FROM reservations WHERE id = $1', [id]);
      if (!r) throw new HttpError(404, 'Reservierung nicht gefunden');
      await assertAvailable({ tableId: r.table_id, placeId: r.place_id, startsAt: r.starts_at, endsAt: r.ends_at }, id);
    }
    // an already cancelled reservation keeps the name of whoever cancelled it first
    await q(
      `UPDATE reservations SET status = $2, cancelled_by_staff_id = $3, cancelled_at = CASE WHEN $4 THEN now() END
       WHERE id = $1 AND status <> 'checked_in' AND NOT ($4 AND status = 'cancelled')`,
      [id, status, cancelledBy, cancelled],
    );
    broadcast('reservations', 'floor');
    return { id };
  });
}
