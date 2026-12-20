import { z, ZodTypeAny } from 'zod';
import { HttpError } from './sessions.js';

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, `Ungültige Eingabe${first?.path.length ? ` (${first.path.join('.')})` : ''}: ${first?.message ?? ''}`);
  }
  return r.data;
}

export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const isRealDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v;
/** A day that exists, for planning (2000-2100) */
export const calendarDay = z.string().refine((v) => isRealDate(v) && v >= '2000-01-01' && v <= '2100-12-31', 'Ungültiges Datum');
/** A date of birth; empty = unknown */
export const birthDate = z
  .string()
  .refine((v) => v === '' || isRealDate(v), 'Ungültiges Geburtsdatum')
  .refine((v) => v === '' || (v >= '1900-01-01' && v <= new Date().toISOString().slice(0, 10)), 'Ungültiges Geburtsdatum')
  .nullish();
/** Optional address, e.g. of a member; empty = unknown */
export const optEmail = z.string().trim().max(120).refine((v) => v === '' || z.string().email().safeParse(v).success, 'keine gültige E-Mail-Adresse').nullish();
export const optText = z.string().trim().max(2000).nullish();
