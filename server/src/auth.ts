import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { one } from './db.js';

/** display = customer-facing front screen, may only read /api/display */
export type Role = 'admin' | 'desk' | 'display';

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: Role;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export const COOKIE_NAME = 'tm_session';
const SESSION_HOURS = 16;
/** The front screen runs unattended and must not end up on the login page every day */
const DISPLAY_SESSION_HOURS = 365 * 24;
export const sessionHours = (role: Role) => (role === 'display' ? DISPLAY_SESSION_HOURS : SESSION_HOURS);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

/** Cookie value: "<userId>.<expiresEpochMs>", signed by @fastify/cookie */
export function makeSessionValue(userId: number, role: Role): string {
  return `${userId}.${Date.now() + sessionHours(role) * 3600_000}`;
}

export async function loadUser(req: FastifyRequest): Promise<AuthUser | undefined> {
  const raw = req.cookies[COOKIE_NAME];
  if (!raw) return undefined;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return undefined;
  const [idStr, expStr] = unsigned.value.split('.');
  if (Number(expStr) < Date.now()) return undefined;
  return one<AuthUser>(
    'SELECT id, username, display_name, role FROM users WHERE id = $1 AND active',
    [Number(idStr)],
  );
}

/** Any login including the front screen - only for endpoints that expose nothing confidential */
export async function requireLogin(req: FastifyRequest, reply: FastifyReply) {
  const user = await loadUser(req);
  if (!user) return reply.code(401).send({ error: 'Nicht angemeldet' });
  req.user = user;
}

/** Staff: desk or administrator */
export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  const user = await loadUser(req);
  if (!user) return reply.code(401).send({ error: 'Nicht angemeldet' });
  if (user.role === 'display') return reply.code(403).send({ error: 'Für den Kundenbildschirm nicht erlaubt' });
  req.user = user;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const user = await loadUser(req);
  if (!user) return reply.code(401).send({ error: 'Nicht angemeldet' });
  if (user.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
  req.user = user;
}
