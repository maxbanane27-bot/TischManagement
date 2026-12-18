import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../events.js';
import { HttpError } from '../sessions.js';
import { idParam, optText, parse } from '../util.js';

const body = z.object({
  tableId: z.number().int().positive(),
  customerName: z.string().trim().min(1, 'Name fehlt').max(120),
  phone: z.string().trim().max(40).nullish(),
  memberId: z.number().int().positive().nullish(),
  persons: z.number().int().min(1).max(50),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  notes: optText,
});

async function assertNoOverlap(tableId: number, startsAt: string, endsAt: string, exceptId?: number) {
  if (new Date(endsAt) <= new Date(startsAt)) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen');
  const clash = await one<{ customer_name: string; starts_at: Date }>(
    `SELECT customer_name, starts_at FROM reservations
     WHERE table_id = $1 AND status = 'booked' AND starts_at < $3 AND ends_at > $2 AND id <> coalesce($4, -1) LIMIT 1`,
    [tableId, startsAt, endsAt, exceptId ?? null],
  );
  if (clash) {
    const t = new Date(clash.starts_at).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: process.env.TZ || 'Europe/Vienna' });
    throw new HttpError(409, `Der Tisch ist in diesem Zeitraum bereits reserviert (${clash.customer_name}, ${t} Uhr)`);
  }
}

export default async function reservationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireUser);

  app.get('/api/reservations', async (req) => {
    const f = parse(z.object({ from: z.string(), to: z.string(), includeCancelled: z.coerce.boolean().optional() }), req.query);
    return q(
      `SELECT r.*, bt.number AS table_number, bt.room_id, tt.name AS type_name, u.display_name AS created_by_name,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name
       FROM reservations r
       JOIN billiard_tables bt ON bt.id = r.table_id
       JOIN table_types tt ON tt.id = bt.table_type_id
       LEFT JOIN members m ON m.id = r.member_id
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.starts_at < $2 AND r.ends_at > $1 ${f.includeCancelled ? '' : `AND r.status IN ('booked', 'checked_in')`}
       ORDER BY r.starts_at, bt.number`,
      [f.from, f.to],
    );
  });

  /** Upcoming (not yet ended) reservations matching a name, member name or phone number */
  app.get('/api/reservations/search', async (req) => {
    const f = parse(z.object({ q: z.string().trim().min(1, 'Suchbegriff fehlt').max(100) }), req.query);
    const pattern = `%${f.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return q(
      `SELECT r.*, bt.number AS table_number, bt.room_id, tt.name AS type_name, u.display_name AS created_by_name,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name
       FROM reservations r
       JOIN billiard_tables bt ON bt.id = r.table_id
       JOIN table_types tt ON tt.id = bt.table_type_id
       LEFT JOIN members m ON m.id = r.member_id
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.ends_at > now() AND r.status IN ('booked', 'checked_in')
         AND (lower(r.customer_name) LIKE $1 OR lower(coalesce(m.first_name || ' ' || m.last_name, '')) LIKE $1 OR coalesce(r.phone, '') LIKE $1)
       ORDER BY r.starts_at, bt.number
       LIMIT 200`,
      [pattern],
    );
  });

  app.post('/api/reservations', async (req) => {
    const b = parse(body, req.body);
    await assertNoOverlap(b.tableId, b.startsAt, b.endsAt);
    const row = await one<{ id: number }>(
      `INSERT INTO reservations (table_id, customer_name, phone, member_id, persons, starts_at, ends_at, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [b.tableId, b.customerName, b.phone || null, b.memberId ?? null, b.persons, b.startsAt, b.endsAt, b.notes ?? null, req.user!.id],
    );
    broadcast('reservations', 'floor');
    return { id: row!.id };
  });

  app.put('/api/reservations/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(body, req.body);
    await assertNoOverlap(b.tableId, b.startsAt, b.endsAt, id);
    await q(
      `UPDATE reservations SET table_id = $2, customer_name = $3, phone = $4, member_id = $5, persons = $6, starts_at = $7, ends_at = $8, notes = $9
       WHERE id = $1 AND status = 'booked'`,
      [id, b.tableId, b.customerName, b.phone || null, b.memberId ?? null, b.persons, b.startsAt, b.endsAt, b.notes ?? null],
    );
    broadcast('reservations', 'floor');
    return { id };
  });

  app.post('/api/reservations/:id/status', async (req) => {
    const { id } = parse(idParam, req.params);
    const { status } = parse(z.object({ status: z.enum(['booked', 'cancelled', 'no_show']) }), req.body);
    await q(`UPDATE reservations SET status = $2 WHERE id = $1 AND status <> 'checked_in'`, [id, status]);
    broadcast('reservations', 'floor');
    return { id };
  });
}
