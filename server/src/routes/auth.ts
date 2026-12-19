import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../db.js';
import { COOKIE_NAME, hashPassword, loadUser, makeSessionValue, requireUser, Role, sessionHours, verifyPassword } from '../auth.js';
import { HttpError } from '../sessions.js';
import { parse } from '../util.js';

const failed = new Map<string, { count: number; until: number }>();

export default async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const b = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body);
    const key = `${req.ip}:${b.username.toLowerCase()}`;
    const f = failed.get(key);
    if (f && f.until > Date.now()) throw new HttpError(429, 'Zu viele Fehlversuche – bitte eine Minute warten');

    const user = await one<{ id: number; password_hash: string; username: string; display_name: string; role: Role }>(
      'SELECT id, password_hash, username, display_name, role FROM users WHERE lower(username) = lower($1) AND active',
      [b.username],
    );
    if (!user || !verifyPassword(b.password, user.password_hash)) {
      const count = (f?.count ?? 0) + 1;
      failed.set(key, { count, until: count >= 5 ? Date.now() + 60_000 : 0 });
      throw new HttpError(401, 'Benutzername oder Passwort falsch');
    }
    failed.delete(key);
    reply.setCookie(COOKIE_NAME, makeSessionValue(user.id, user.role), {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      signed: true,
      maxAge: sessionHours(user.role) * 3600,
    });
    return { id: user.id, username: user.username, display_name: user.display_name, role: user.role };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req, reply) => {
    const user = await loadUser(req);
    if (!user) return reply.code(401).send({ error: 'Nicht angemeldet' });
    return user;
  });

  app.post('/api/auth/password', { preHandler: requireUser }, async (req) => {
    const b = parse(z.object({ current: z.string(), next: z.string().min(4, 'Neues Passwort zu kurz (min. 4 Zeichen)') }), req.body);
    const row = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    if (!row || !verifyPassword(b.current, row.password_hash)) throw new HttpError(400, 'Aktuelles Passwort ist falsch');
    await q('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user!.id, hashPassword(b.next)]);
    return { ok: true };
  });
}
