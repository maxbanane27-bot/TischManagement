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
export const optText = z.string().trim().max(2000).nullish();
