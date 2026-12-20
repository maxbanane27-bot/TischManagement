import type { FastifyInstance } from 'fastify';
import { z, ZodTypeAny } from 'zod';
import { one, q, tx } from '../db.js';
import { hashPassword, requireAdmin, requireUser } from '../auth.js';
import { broadcast } from '../events.js';
import { getSettings, saveSetting } from '../settings.js';
import { loadOpening } from '../opening.js';
import { HttpError } from '../sessions.js';
import { calendarDay, idParam, parse } from '../util.js';

const name = z.string().trim().min(1, 'Name fehlt').max(120);
const sort = z.number().int().min(0).max(9999).default(0);

/** Simple lookup tables share one CRUD implementation: body field -> column */
const entities: Record<string, { table: string; schema: z.ZodObject<any>; columns: Record<string, string> }> = {
  rooms: {
    table: 'rooms',
    schema: z.object({ name, sortOrder: sort, active: z.boolean().default(true) }),
    columns: { name: 'name', sortOrder: 'sort_order', active: 'active' },
  },
  'table-types': {
    table: 'table_types',
    schema: z.object({ name, kind: z.enum(['pool', 'snooker']), sortOrder: sort, active: z.boolean().default(true) }),
    columns: { name: 'name', kind: 'kind', sortOrder: 'sort_order', active: 'active' },
  },
  categories: {
    table: 'customer_categories',
    schema: z.object({
      name,
      description: z.string().trim().max(300).nullish(),
      earnsBonus: z.boolean().default(false),
      isDefault: z.boolean().default(false),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#64748b'),
      sortOrder: sort,
      active: z.boolean().default(true),
    }),
    columns: { name: 'name', description: 'description', earnsBonus: 'earns_bonus', isDefault: 'is_default', color: 'color', sortOrder: 'sort_order', active: 'active' },
  },
  accessories: {
    table: 'accessories',
    schema: z.object({ name, priceCents: z.number().int().min(0).max(100000), isCue: z.boolean().default(false), sortOrder: sort, active: z.boolean().default(true) }),
    columns: { name: 'name', priceCents: 'price_cents', isCue: 'is_cue', sortOrder: 'sort_order', active: 'active' },
  },
  'cancel-reasons': {
    table: 'cancel_reasons',
    schema: z.object({ label: name, sortOrder: sort, active: z.boolean().default(true) }),
    columns: { label: 'label', sortOrder: 'sort_order', active: 'active' },
  },
  staff: {
    table: 'staff',
    schema: z.object({ name, sortOrder: sort, active: z.boolean().default(true) }),
    columns: { name: 'name', sortOrder: 'sort_order', active: 'active' },
  },
};

const tableBody = z.object({
  number: z.number().int().min(1).max(9999),
  roomId: z.number().int().positive(),
  tableTypeId: z.number().int().positive(),
  posX: z.number().min(0).max(100).optional(),
  posY: z.number().min(0).max(100).optional(),
  rotation: z.number().int().min(0).max(359).optional(),
  scale: z.number().min(0.5).max(2).optional(),
  active: z.boolean().default(true),
  note: z.string().trim().max(300).nullish(),
});

const time = z.string().regex(/^\d{2}:\d{2}$/).nullable();

const settingsSchemas: Record<string, ZodTypeAny> = {
  business: z.object({
    name: z.string().trim().max(120),
    address: z.string().trim().max(300),
    phone: z.string().trim().max(60),
    email: z.string().trim().max(120),
    uid: z.string().trim().max(40),
    receiptFooter: z.string().trim().max(500),
  }),
  billing: z.object({
    incrementMinutes: z.number().int().min(1).max(60),
    minimumMinutes: z.number().int().min(0).max(240),
    vatPercent: z.number().min(0).max(50),
    maxCues: z.number().int().min(1).max(10),
    freeCancelMinutes: z.number().int().min(0).max(120),
    dayChangeHour: z.number().int().min(0).max(12),
    reservationLeadMinutes: z.number().int().min(0).max(1440),
    reservationDefaultMinutes: z.number().int().min(15).max(720),
  }),
  bonus: z.object({
    enabled: z.boolean(),
    pointsPerHour: z.number().min(0).max(1000),
    pointsPerSession: z.number().int().min(0).max(1000),
    redeemThresholdPoints: z.number().int().min(1).max(100000),
    redeemMinutes: z.number().int().min(1).max(600),
  }),
};

function fkViolation(err: any): never {
  if (err?.code === '23503') throw new HttpError(409, 'Wird noch verwendet und kann nicht gelöscht werden – bitte stattdessen deaktivieren');
  if (err?.code === '23505') throw new HttpError(409, 'Dieser Eintrag existiert bereits');
  throw err;
}

export default async function adminRoutes(app: FastifyInstance) {
  /** Master data for all logged-in users (drop-downs, prices, rules) */
  app.get('/api/config', { preHandler: requireUser }, async () => {
    const [settings, rooms, tableTypes, categories, tariffs, accessories, cancelReasons, tables, clubs, places, staff] = await Promise.all([
      getSettings(),
      q('SELECT * FROM rooms ORDER BY sort_order, id'),
      q('SELECT * FROM table_types ORDER BY sort_order, id'),
      q('SELECT * FROM customer_categories ORDER BY sort_order, id'),
      q('SELECT * FROM tariffs'),
      q('SELECT * FROM accessories ORDER BY sort_order, id'),
      q('SELECT * FROM cancel_reasons ORDER BY sort_order, id'),
      q(`SELECT bt.*, tt.name AS type_name, tt.kind FROM billiard_tables bt JOIN table_types tt ON tt.id = bt.table_type_id ORDER BY bt.number`),
      q('SELECT id, name, active FROM clubs ORDER BY name'),
      q('SELECT id, kind, number, active FROM places ORDER BY kind, number'),
      q('SELECT id, name, sort_order, active FROM staff ORDER BY sort_order, name'),
    ]);
    return { settings, rooms, tableTypes, categories, tariffs, accessories, cancelReasons, tables, clubs, places, staff };
  });

  app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);

    for (const [path, def] of Object.entries(entities)) {
      const cols = Object.entries(def.columns);
      admin.post(`/api/admin/${path}`, async (req) => {
        const b = parse(def.schema, req.body) as Record<string, unknown>;
        const row = await tx(async (c) => {
          if (def.table === 'customer_categories' && b.isDefault) await c.query('UPDATE customer_categories SET is_default = false');
          const r = await c.query(
            `INSERT INTO ${def.table} (${cols.map(([, col]) => col).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
            cols.map(([key]) => b[key] ?? null),
          );
          return r.rows[0];
        }).catch(fkViolation);
        broadcast('config', 'floor');
        return { id: row.id };
      });
      admin.put(`/api/admin/${path}/:id`, async (req) => {
        const { id } = parse(idParam, req.params);
        const b = parse(def.schema, req.body) as Record<string, unknown>;
        await tx(async (c) => {
          if (def.table === 'customer_categories' && b.isDefault) await c.query('UPDATE customer_categories SET is_default = false');
          await c.query(
            `UPDATE ${def.table} SET ${cols.map(([, col], i) => `${col} = $${i + 2}`).join(', ')} WHERE id = $1`,
            [id, ...cols.map(([key]) => b[key] ?? null)],
          );
        }).catch(fkViolation);
        broadcast('config', 'floor');
        return { id };
      });
      admin.delete(`/api/admin/${path}/:id`, async (req) => {
        const { id } = parse(idParam, req.params);
        await q(`DELETE FROM ${def.table} WHERE id = $1`, [id]).catch(fkViolation);
        broadcast('config', 'floor');
        return { ok: true };
      });
    }

    // ---- Tables & layout ----
    admin.post('/api/admin/tables', async (req) => {
      const b = parse(tableBody, req.body);
      const r = await one<{ id: number }>(
        `INSERT INTO billiard_tables (number, room_id, table_type_id, pos_x, pos_y, rotation, scale, active, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [b.number, b.roomId, b.tableTypeId, b.posX ?? 50, b.posY ?? 50, b.rotation ?? 0, b.scale ?? 1, b.active, b.note ?? null],
      ).catch(fkViolation);
      broadcast('config', 'floor');
      return { id: r!.id };
    });

    admin.put('/api/admin/tables/:id', async (req) => {
      const { id } = parse(idParam, req.params);
      const b = parse(tableBody, req.body);
      const busy = await one('SELECT 1 FROM session_segments WHERE table_id = $1 AND ended_at IS NULL', [id]);
      const cur = await one<{ table_type_id: number }>('SELECT table_type_id FROM billiard_tables WHERE id = $1', [id]);
      if (busy && (!b.active || cur?.table_type_id !== b.tableTypeId)) {
        throw new HttpError(409, 'Der Tisch ist gerade belegt – Typ oder Status können erst nach dem Abrechnen geändert werden');
      }
      await q(
        `UPDATE billiard_tables SET number = $2, room_id = $3, table_type_id = $4, pos_x = coalesce($5, pos_x), pos_y = coalesce($6, pos_y),
           rotation = coalesce($7, rotation), scale = coalesce($8, scale), active = $9, note = $10
         WHERE id = $1`,
        [id, b.number, b.roomId, b.tableTypeId, b.posX ?? null, b.posY ?? null, b.rotation ?? null, b.scale ?? null, b.active, b.note ?? null],
      ).catch(fkViolation);
      broadcast('config', 'floor');
      return { id };
    });

    admin.delete('/api/admin/tables/:id', async (req) => {
      const { id } = parse(idParam, req.params);
      await q('DELETE FROM billiard_tables WHERE id = $1', [id]).catch(fkViolation);
      broadcast('config', 'floor');
      return { ok: true };
    });

    admin.put('/api/admin/layout', async (req) => {
      const items = parse(
        z.array(
          z.object({
            id: z.number().int().positive(),
            roomId: z.number().int().positive(),
            posX: z.number().min(0).max(100),
            posY: z.number().min(0).max(100),
            rotation: z.number().int().min(0).max(359),
            scale: z.number().min(0.5).max(2),
            number: z.number().int().min(1).max(9999).optional(),
          }),
        ),
        req.body,
      );
      const seen = new Set<number>();
      for (const it of items) {
        if (it.number === undefined) continue;
        if (seen.has(it.number)) throw new HttpError(409, `Tischnummer ${it.number} ist mehrfach vergeben`);
        seen.add(it.number);
      }
      await tx(async (c) => {
        // Renumbering in two steps, so that swapping two numbers (e.g. 5 ↔ 6) does not trip the UNIQUE constraint midway
        const renumber = items.filter((it) => it.number !== undefined);
        for (const it of renumber) {
          await c.query('UPDATE billiard_tables SET number = -id WHERE id = $1 AND number <> $2', [it.id, it.number]);
        }
        for (const it of items) {
          await c.query(
            'UPDATE billiard_tables SET room_id = $2, pos_x = $3, pos_y = $4, rotation = $5, scale = $6, number = coalesce($7, number) WHERE id = $1',
            [it.id, it.roomId, it.posX, it.posY, it.rotation, it.scale, it.number ?? null],
          );
        }
      }).catch((err) => {
        if (err?.code === '23505') throw new HttpError(409, 'Diese Tischnummer ist bereits an einen anderen Tisch vergeben');
        throw err;
      });
      broadcast('config', 'floor');
      return { ok: true };
    });

    // ---- Dart boards and tables to sit at: only their number is configured ----
    admin.put('/api/admin/places', async (req) => {
      const count = z.number().int().min(0).max(50);
      const b = parse(z.object({ dart: count, gastro: count }), req.body);
      await tx(async (c) => {
        for (const [kind, n] of Object.entries(b)) {
          const booked = await one<{ number: number }>(
            `SELECT p.number FROM places p JOIN reservations r ON r.place_id = p.id
             WHERE p.kind = $1 AND p.number > $2 AND r.status = 'booked' AND r.ends_at > now() ORDER BY p.number LIMIT 1`,
            [kind, n],
            c,
          );
          if (booked) {
            throw new HttpError(409, `${kind === 'dart' ? 'Dart' : 'Gastro-Tisch'} ${booked.number} hat noch künftige Reservierungen – bitte zuerst verschieben oder stornieren`);
          }
          await c.query('INSERT INTO places (kind, number) SELECT $1, generate_series(1, $2::int) ON CONFLICT DO NOTHING', [kind, n]);
          await c.query('UPDATE places SET active = (number <= $2) WHERE kind = $1', [kind, n]); // keeps past reservations
        }
      });
      broadcast('config', 'reservations');
      return { ok: true };
    });

    // ---- Tariffs ----
    admin.put('/api/admin/tariffs', async (req) => {
      const b = parse(
        z.object({
          prices: z.array(z.object({ categoryId: z.number().int().positive(), tableTypeId: z.number().int().positive(), priceCents: z.number().int().min(0).max(1000000).nullable() })),
          /** categories marked as "Überwachter Tarif", all others are not */
          monitored: z.array(z.number().int().positive()),
        }),
        req.body,
      );
      await tx(async (c) => {
        await c.query('UPDATE customer_categories SET monitored = (id = ANY($1::int[]))', [b.monitored]);
        for (const r of b.prices) {
          if (r.priceCents === null) {
            await c.query('DELETE FROM tariffs WHERE customer_category_id = $1 AND table_type_id = $2', [r.categoryId, r.tableTypeId]);
          } else {
            await c.query(
              `INSERT INTO tariffs VALUES ($1, $2, $3) ON CONFLICT (customer_category_id, table_type_id) DO UPDATE SET price_per_hour_cents = EXCLUDED.price_per_hour_cents`,
              [r.categoryId, r.tableTypeId, r.priceCents],
            );
          }
        }
      });
      broadcast('config');
      return { ok: true };
    });

    // ---- Settings ----
    admin.put('/api/admin/settings/:key', async (req) => {
      const { key } = parse(z.object({ key: z.enum(['business', 'billing', 'bonus']) }), req.params);
      const value = parse(settingsSchemas[key], req.body);
      await saveSetting(key, value);
      broadcast('config', 'floor');
      return { ok: true };
    });

    // ---- Users ----
    admin.get('/api/admin/users', async () => q('SELECT id, username, display_name, role, active, created_at FROM users ORDER BY role, username'));

    const userBody = z.object({
      username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/, 'Nur Buchstaben, Ziffern, . _ -'),
      displayName: z.string().trim().min(1).max(80),
      role: z.enum(['admin', 'desk', 'display']),
      active: z.boolean().default(true),
      password: z.string().min(4, 'Passwort zu kurz (min. 4 Zeichen)').max(200).optional(),
    });

    admin.post('/api/admin/users', async (req) => {
      const b = parse(userBody, req.body);
      if (!b.password) throw new HttpError(400, 'Bitte ein Passwort vergeben');
      const r = await one<{ id: number }>(
        'INSERT INTO users (username, display_name, role, active, password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [b.username, b.displayName, b.role, b.active, hashPassword(b.password)],
      ).catch(fkViolation);
      return { id: r!.id };
    });

    admin.put('/api/admin/users/:id', async (req) => {
      const { id } = parse(idParam, req.params);
      const b = parse(userBody, req.body);
      if (id === req.user!.id && (b.role !== 'admin' || !b.active)) throw new HttpError(400, 'Sie können sich nicht selbst die Admin-Rechte entziehen');
      // a front screen stays logged in for a year - that login must never turn into a staff login
      const current = await one<{ role: string }>('SELECT role FROM users WHERE id = $1', [id]);
      if (current && current.role !== b.role && (current.role === 'display' || b.role === 'display')) {
        throw new HttpError(400, 'Die Rolle „Kundenbildschirm“ kann nicht geändert werden – bitte einen eigenen Benutzer anlegen');
      }
      await q('UPDATE users SET username = $2, display_name = $3, role = $4, active = $5 WHERE id = $1', [id, b.username, b.displayName, b.role, b.active]).catch(fkViolation);
      if (b.password) await q('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hashPassword(b.password)]);
      return { id };
    });

    // ---- Opening hours ----
    admin.get('/api/admin/opening', async () => loadOpening());

    admin.put('/api/admin/opening', async (req) => {
      const b = parse(
        z.object({
          seasons: z.array(
            z.object({
              name,
              startsOn: calendarDay,
              hours: z.array(z.object({ weekday: z.number().int().min(1).max(7), openTime: time, closeTime: time, closed: z.boolean() })).length(7),
            }),
          ).min(1, 'Mindestens eine Saison erforderlich'),
          exceptions: z.array(z.object({ day: calendarDay, openTime: time, closeTime: time, closed: z.boolean(), note: z.string().trim().max(200).nullish() })),
        }),
        req.body,
      );
      const twice = (days: string[]) => days.find((d, i) => days.indexOf(d) !== i)?.split('-').reverse().join('.');
      const season = twice(b.seasons.map((s) => s.startsOn));
      if (season) throw new HttpError(400, `Zwei Saisonen beginnen am ${season}`);
      const special = twice(b.exceptions.map((e) => e.day));
      if (special) throw new HttpError(400, `Der Sondertag ${special} ist doppelt eingetragen`);
      await tx(async (c) => {
        await c.query('DELETE FROM opening_seasons');
        for (const s of b.seasons) {
          const r = await c.query('INSERT INTO opening_seasons (name, starts_on) VALUES ($1,$2) RETURNING id', [s.name, s.startsOn]);
          for (const h of s.hours) {
            await c.query('INSERT INTO opening_hours (season_id, weekday, open_time, close_time, closed) VALUES ($1,$2,$3,$4,$5)', [
              r.rows[0].id, h.weekday, h.closed ? null : h.openTime, h.closed ? null : h.closeTime, h.closed,
            ]);
          }
        }
        await c.query('DELETE FROM opening_exceptions');
        for (const e of b.exceptions) {
          await c.query('INSERT INTO opening_exceptions (day, open_time, close_time, closed, note) VALUES ($1,$2,$3,$4,$5)', [
            e.day, e.closed ? null : e.openTime, e.closed ? null : e.closeTime, e.closed, e.note ?? null,
          ]);
        }
      }).catch(fkViolation);
      broadcast('config');
      return { ok: true };
    });
  });
}
