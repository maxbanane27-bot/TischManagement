import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q } from '../db.js';
import { requireUser } from '../auth.js';
import { displayState, PAID_MS } from '../display.js';
import { broadcast } from '../events.js';
import { getSettings } from '../settings.js';
import {
  addItems, cancelSession, checkout, removeItem, sessionDetail, startSession, switchTable, updateSession,
} from '../sessions.js';
import { idParam, optText, parse } from '../util.js';

const itemsSchema = z.array(z.object({ accessoryId: z.number().int().positive(), quantity: z.number().int().min(1).max(10) })).max(20);
const paymentMethod = z.enum(['bar', 'karte', 'sonstige']);

export default async function floorRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireUser);

  /** Everything the main screen needs in one call */
  app.get('/api/floor', async () => {
    const settings = await getSettings();
    const rooms = await q('SELECT id, name, sort_order FROM rooms WHERE active ORDER BY sort_order, id');
    const tables = await q(
      `SELECT bt.id, bt.number, bt.room_id, bt.table_type_id, tt.name AS type_name, tt.kind,
              bt.pos_x, bt.pos_y, bt.rotation, bt.scale, bt.active, bt.note,
              s.id AS session_id, s.started_at AS session_started_at, sg.started_at AS segment_started_at,
              s.persons, s.customer_name, cc.name AS category_name, cc.color AS category_color,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name,
              (SELECT coalesce(sum(si.quantity), 0)::int FROM session_items si WHERE si.session_id = s.id AND si.is_cue) AS cues,
              (SELECT count(*)::int FROM session_segments x WHERE x.session_id = s.id) AS segment_count,
              r.id AS res_id, r.customer_name AS res_name, r.starts_at AS res_starts_at, r.ends_at AS res_ends_at, r.persons AS res_persons
       FROM billiard_tables bt
       JOIN table_types tt ON tt.id = bt.table_type_id
       LEFT JOIN session_segments sg ON sg.table_id = bt.id AND sg.ended_at IS NULL
       LEFT JOIN sessions s ON s.id = sg.session_id
       LEFT JOIN customer_categories cc ON cc.id = s.customer_category_id
       LEFT JOIN members m ON m.id = s.member_id
       LEFT JOIN LATERAL (
         SELECT * FROM reservations r
         WHERE r.table_id = bt.id AND r.status = 'booked' AND r.ends_at > now()
           AND r.starts_at <= now() + make_interval(mins => $1)
         ORDER BY r.starts_at LIMIT 1
       ) r ON true
       ORDER BY bt.number`,
      [settings.billing.reservationLeadMinutes],
    );
    return { rooms, tables, serverTime: new Date() };
  });

  /** The last 3 bookings of a table (for the cashier) */
  app.get('/api/tables/:id/recent', async (req) => {
    const { id } = parse(idParam, req.params);
    return q(
      `SELECT s.id, s.status, s.started_at, s.ended_at, s.total_cents, s.billed_minutes, s.persons, s.receipt_no,
              s.payment_method, s.customer_name, cc.name AS category_name,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name
       FROM sessions s
       JOIN customer_categories cc ON cc.id = s.customer_category_id
       LEFT JOIN members m ON m.id = s.member_id
       WHERE s.status <> 'running' AND EXISTS (SELECT 1 FROM session_segments sg WHERE sg.session_id = s.id AND sg.table_id = $1)
       ORDER BY s.ended_at DESC LIMIT 3`,
      [id],
    );
  });

  app.post('/api/sessions', async (req) => {
    const body = parse(
      z.object({
        tableId: z.number().int().positive(),
        categoryId: z.number().int().positive(),
        memberId: z.number().int().positive().nullish(),
        customerName: optText,
        persons: z.number().int().min(1).max(50),
        notes: optText,
        reservationId: z.number().int().positive().nullish(),
        items: itemsSchema.optional(),
      }),
      req.body,
    );
    const id = await startSession(body, req.user!.id);
    broadcast('floor', 'reservations');
    return sessionDetail(id);
  });

  app.get('/api/sessions/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const { bonusRewards } = parse(z.object({ bonusRewards: z.coerce.number().int().min(0).max(100).optional() }), req.query);
    return sessionDetail(id, { bonusRewards });
  });

  app.patch('/api/sessions/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(
      z.object({
        persons: z.number().int().min(1).max(50).optional(),
        categoryId: z.number().int().positive().optional(),
        memberId: z.number().int().positive().nullable().optional(),
        customerName: optText,
        notes: optText,
      }),
      req.body,
    );
    await updateSession(id, body);
    broadcast('floor');
    return sessionDetail(id);
  });

  app.post('/api/sessions/:id/items', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ items: itemsSchema }), req.body);
    await addItems(id, body.items, req.user!.id);
    broadcast('floor');
    return sessionDetail(id);
  });

  app.delete('/api/sessions/:id/items/:itemId', async (req) => {
    const { id, itemId } = parse(z.object({ id: z.coerce.number().int(), itemId: z.coerce.number().int() }), req.params);
    await removeItem(id, itemId);
    broadcast('floor');
    return sessionDetail(id);
  });

  app.post('/api/sessions/:id/switch', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ toTableId: z.number().int().positive() }), req.body);
    await switchTable(id, body.toTableId);
    broadcast('floor');
    return sessionDetail(id);
  });

  app.post('/api/sessions/:id/checkout', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(z.object({ paymentMethod, bonusRewards: z.number().int().min(0).max(100).default(0) }), req.body);
    await checkout(id, body, req.user!.id);
    if (displayState.paid(id)) setTimeout(() => broadcast('display'), PAID_MS + 100).unref(); // back to the tariffs
    broadcast('floor', 'sessions', 'members', 'display');
    return sessionDetail(id);
  });

  app.post('/api/sessions/:id/cancel', async (req) => {
    const { id } = parse(idParam, req.params);
    const body = parse(
      z.object({ reasonId: z.number().int().positive(), staffId: z.number().int().positive().nullish(), note: optText, charge: z.boolean(), paymentMethod: paymentMethod.optional() }),
      req.body,
    );
    await cancelSession(id, body, req.user!.id);
    broadcast('floor', 'sessions', 'reservations');
    return sessionDetail(id);
  });

  /** Receipt search (reprint receipts days later) */
  app.get('/api/receipts', async (req) => {
    const f = parse(
      z.object({
        from: z.string().optional(),
        to: z.string().optional(),
        search: z.string().trim().max(100).optional(),
        tableNumber: z.coerce.number().int().optional(),
      }),
      req.query,
    );
    const where: string[] = [`s.status <> 'running'`];
    const vals: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      vals.push(v);
      where.push(sql.replace('?', `$${vals.length}`));
    };
    if (f.from) add('s.business_date >= ?', f.from);
    if (f.to) add('s.business_date <= ?', f.to);
    if (f.tableNumber) add('EXISTS (SELECT 1 FROM session_segments x JOIN billiard_tables b ON b.id = x.table_id WHERE x.session_id = s.id AND b.number = ?)', f.tableNumber);
    if (f.search) {
      vals.push(`%${f.search.toLowerCase()}%`);
      const p = `$${vals.length}`;
      where.push(`(lower(coalesce(s.customer_name, '')) LIKE ${p} OR lower(coalesce(m.first_name || ' ' || m.last_name, '')) LIKE ${p}
                   OR s.receipt_no::text = trim(both '%' from ${p}) OR lower(coalesce(m.member_no, '')) LIKE ${p})`);
    }
    return q(
      `SELECT s.id, s.status, s.receipt_no, s.business_date, s.started_at, s.ended_at, s.total_cents, s.payment_method,
              s.persons, s.billed_minutes, s.customer_name, cc.name AS category_name, st.name AS cancelled_by_name,
              CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name,
              (SELECT string_agg(b.number::text, ' → ' ORDER BY x.started_at) FROM session_segments x JOIN billiard_tables b ON b.id = x.table_id WHERE x.session_id = s.id) AS tables
       FROM sessions s
       JOIN customer_categories cc ON cc.id = s.customer_category_id
       LEFT JOIN members m ON m.id = s.member_id
       LEFT JOIN staff st ON st.id = s.cancelled_by_staff_id
       WHERE ${where.join(' AND ')}
       ORDER BY s.ended_at DESC LIMIT 200`,
      vals,
    );
  });
}
