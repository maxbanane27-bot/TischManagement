import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { requireAdmin, requireUser } from '../auth.js';
import { broadcast } from '../events.js';
import { getSettings } from '../settings.js';
import { availableRewards } from '../pricing.js';
import { HttpError } from '../sessions.js';
import { birthDate, idParam, optText, parse } from '../util.js';

const memberBody = z.object({
  memberNo: z.string().trim().max(40).nullish(),
  firstName: z.string().trim().min(1, 'Vorname fehlt').max(80),
  lastName: z.string().trim().min(1, 'Nachname fehlt').max(80),
  phone: z.string().trim().max(40).nullish(),
  email: z.string().trim().max(120).nullish(),
  birthday: birthDate,
  birthdayMailConsent: z.boolean().optional(), // left out = unchanged
  categoryId: z.number().int().positive(),
  clubId: z.number().int().positive().nullish(),
  notes: optText,
  active: z.boolean().optional(),
});

const clubBody = z.object({
  name: z.string().trim().min(1, 'Name fehlt').max(120),
  contactPerson: z.string().trim().max(120).nullish(),
  phone: z.string().trim().max(40).nullish(),
  email: z.string().trim().max(120).nullish(),
  notes: optText,
  active: z.boolean().optional(),
});

const MEMBER_LIST = `
  SELECT m.id, m.member_no, m.first_name, m.last_name, m.phone, m.email, m.birthday, m.birthday_mail_consent_at, m.customer_category_id, cc.name AS category_name,
         cc.color AS category_color, m.club_id, cl.name AS club_name, m.notes, m.active, (m.photo IS NOT NULL) AS has_photo,
         coalesce((SELECT sum(points) FROM bonus_transactions b WHERE b.member_id = m.id), 0)::int AS bonus_points,
         (SELECT max(s.ended_at) FROM sessions s WHERE s.member_id = m.id) AS last_visit
  FROM members m
  JOIN customer_categories cc ON cc.id = m.customer_category_id
  LEFT JOIN clubs cl ON cl.id = m.club_id`;

function uniqueViolation(err: any) {
  if (err?.code === '23505') throw new HttpError(409, 'Diese Mitgliedsnummer ist bereits vergeben');
  throw err;
}

export default async function memberRoutes(app: FastifyInstance) {
  app.get('/api/members', { preHandler: requireUser }, async (req) => {
    const f = parse(
      z.object({ search: z.string().trim().max(100).optional(), clubId: z.coerce.number().int().optional(), all: z.coerce.boolean().optional() }),
      req.query,
    );
    const where: string[] = [];
    const vals: unknown[] = [];
    if (!f.all) where.push('m.active');
    if (f.clubId) {
      vals.push(f.clubId);
      where.push(`m.club_id = $${vals.length}`);
    }
    if (f.search) {
      vals.push(`%${f.search.toLowerCase()}%`);
      const p = `$${vals.length}`;
      where.push(`(lower(m.first_name || ' ' || m.last_name) LIKE ${p} OR lower(m.last_name || ' ' || m.first_name) LIKE ${p}
                   OR lower(coalesce(m.member_no, '')) LIKE ${p} OR lower(coalesce(cl.name, '')) LIKE ${p} OR coalesce(m.phone, '') LIKE ${p})`);
    }
    return q(`${MEMBER_LIST} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.last_name, m.first_name LIMIT 500`, vals);
  });

  app.get('/api/members/:id', { preHandler: requireUser }, async (req) => {
    const { id } = parse(idParam, req.params);
    const member = await one(`${MEMBER_LIST} WHERE m.id = $1`, [id]);
    if (!member) throw new HttpError(404, 'Mitglied nicht gefunden');
    const settings = await getSettings();
    const bonusHistory = await q(
      `SELECT b.id, b.points, b.kind, b.note, b.created_at, b.session_id, s.receipt_no, u.display_name AS created_by_name
       FROM bonus_transactions b LEFT JOIN sessions s ON s.id = b.session_id LEFT JOIN users u ON u.id = b.created_by
       WHERE b.member_id = $1 ORDER BY b.created_at DESC LIMIT 100`,
      [id],
    );
    const sessions = await q(
      `SELECT s.id, s.status, s.receipt_no, s.started_at, s.ended_at, s.billed_minutes, s.total_cents, s.persons,
              (SELECT string_agg(b.number::text, ' → ' ORDER BY x.started_at) FROM session_segments x JOIN billiard_tables b ON b.id = x.table_id WHERE x.session_id = s.id) AS tables
       FROM sessions s WHERE s.member_id = $1 ORDER BY s.started_at DESC LIMIT 50`,
      [id],
    );
    const totals = await one(
      `SELECT count(*)::int AS visits, coalesce(sum(billed_minutes), 0)::int AS minutes, coalesce(sum(total_cents), 0)::int AS revenue
       FROM sessions WHERE member_id = $1 AND status = 'finished'`,
      [id],
    );
    return {
      ...member,
      rewardsAvailable: availableRewards(member.bonus_points, settings.bonus),
      bonusHistory,
      sessions,
      totals,
    };
  });

  app.post('/api/members', { preHandler: requireUser }, async (req) => {
    const b = parse(memberBody, req.body);
    const row = await one<{ id: number }>(
      `INSERT INTO members (member_no, first_name, last_name, phone, email, customer_category_id, club_id, notes, birthday, birthday_mail_consent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $10::boolean THEN now() END) RETURNING id`,
      [b.memberNo || null, b.firstName, b.lastName, b.phone || null, b.email || null, b.categoryId, b.clubId ?? null, b.notes ?? null, b.birthday || null, b.birthdayMailConsent ?? false],
    ).catch(uniqueViolation);
    broadcast('members', 'clubs');
    return { id: row!.id };
  });

  app.put('/api/members/:id', { preHandler: requireUser }, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(memberBody, req.body);
    if (b.active === false && req.user!.role !== 'admin') throw new HttpError(403, 'Nur Administratoren können Mitglieder deaktivieren');
    await q(
      `UPDATE members SET member_no = $2, first_name = $3, last_name = $4, phone = $5, email = $6, customer_category_id = $7,
         club_id = $8, notes = $9, active = coalesce($10, active), birthday = $11,
         birthday_mail_consent_at = CASE WHEN $12::boolean IS NULL THEN birthday_mail_consent_at WHEN $12::boolean THEN coalesce(birthday_mail_consent_at, now()) END
       WHERE id = $1`,
      [id, b.memberNo || null, b.firstName, b.lastName, b.phone || null, b.email || null, b.categoryId, b.clubId ?? null, b.notes ?? null, b.active ?? null, b.birthday || null, b.birthdayMailConsent ?? null],
    ).catch(uniqueViolation);
    broadcast('members', 'clubs', 'floor');
    return { id };
  });

  /** Photo upload as data URL (the browser downsizes the picture before sending) */
  app.put('/api/members/:id/photo', { preHandler: requireUser, bodyLimit: 3 * 1024 * 1024 }, async (req) => {
    const { id } = parse(idParam, req.params);
    const { dataUrl } = parse(z.object({ dataUrl: z.string().nullable() }), req.body);
    if (dataUrl === null) {
      await q('UPDATE members SET photo = NULL, photo_mime = NULL WHERE id = $1', [id]);
    } else {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
      if (!m) throw new HttpError(400, 'Ungültiges Bildformat');
      await q('UPDATE members SET photo = $2, photo_mime = $3 WHERE id = $1', [id, Buffer.from(m[2], 'base64'), m[1]]);
    }
    broadcast('members');
    return { ok: true };
  });

  app.get('/api/members/:id/photo', { preHandler: requireUser }, async (req, reply) => {
    const { id } = parse(idParam, req.params);
    const row = await one<{ photo: Buffer | null; photo_mime: string | null }>('SELECT photo, photo_mime FROM members WHERE id = $1', [id]);
    if (!row?.photo) return reply.code(404).send({ error: 'Kein Foto' });
    reply.header('Cache-Control', 'private, max-age=60');
    return reply.type(row.photo_mime ?? 'image/jpeg').send(row.photo);
  });

  /** Manual correction of bonus points (admin only) */
  app.post('/api/members/:id/bonus', { preHandler: requireAdmin }, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ points: z.number().int().refine((v) => v !== 0, 'Punkte dürfen nicht 0 sein'), note: z.string().trim().min(1, 'Begründung fehlt').max(200) }), req.body);
    await q(`INSERT INTO bonus_transactions (member_id, points, kind, note, created_by) VALUES ($1, $2, 'adjust', $3, $4)`, [id, b.points, b.note, req.user!.id]);
    broadcast('members');
    return { ok: true };
  });

  // ---- Clubs ----
  app.get('/api/clubs', { preHandler: requireUser }, async () => {
    return q(
      `SELECT cl.*, count(m.id)::int AS member_count,
              coalesce((SELECT sum(b.points) FROM bonus_transactions b JOIN members mm ON mm.id = b.member_id WHERE mm.club_id = cl.id), 0)::int AS bonus_points
       FROM clubs cl LEFT JOIN members m ON m.club_id = cl.id AND m.active
       GROUP BY cl.id ORDER BY cl.active DESC, cl.name`,
    );
  });

  app.get('/api/clubs/:id', { preHandler: requireUser }, async (req) => {
    const { id } = parse(idParam, req.params);
    // optional year filter for the totals (by business date); without it the totals cover all time
    const { year } = parse(z.object({ year: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(2000).max(2100).optional()) }), req.query);
    const club = await one('SELECT * FROM clubs WHERE id = $1', [id]);
    if (!club) throw new HttpError(404, 'Club nicht gefunden');
    const members = await q(`${MEMBER_LIST} WHERE m.club_id = $1 ORDER BY bonus_points DESC, m.last_name`, [id]);
    const totals = await one(
      `SELECT count(s.id)::int AS visits, coalesce(sum(s.billed_minutes), 0)::int AS minutes, coalesce(sum(s.total_cents), 0)::int AS revenue
       FROM sessions s JOIN members m ON m.id = s.member_id
       WHERE m.club_id = $1 AND s.status = 'finished' AND ($2::int IS NULL OR extract(year FROM s.business_date) = $2::int)`,
      [id, year ?? null],
    );
    const years = (
      await q<{ y: number }>(
        `SELECT DISTINCT extract(year FROM s.business_date)::int AS y FROM sessions s JOIN members m ON m.id = s.member_id
         WHERE m.club_id = $1 AND s.status = 'finished' ORDER BY y DESC`,
        [id],
      )
    ).map((r) => r.y);
    return { ...club, members, totals, years, year: year ?? null };
  });

  app.post('/api/clubs', { preHandler: requireAdmin }, async (req) => {
    const b = parse(clubBody, req.body);
    const row = await one<{ id: number }>(
      'INSERT INTO clubs (name, contact_person, phone, email, notes) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [b.name, b.contactPerson || null, b.phone || null, b.email || null, b.notes ?? null],
    );
    broadcast('clubs');
    return { id: row!.id };
  });

  app.put('/api/clubs/:id', { preHandler: requireAdmin }, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(clubBody, req.body);
    await q(
      'UPDATE clubs SET name = $2, contact_person = $3, phone = $4, email = $5, notes = $6, active = coalesce($7, active) WHERE id = $1',
      [id, b.name, b.contactPerson || null, b.phone || null, b.email || null, b.notes ?? null, b.active ?? null],
    );
    broadcast('clubs', 'members');
    return { id };
  });
}
