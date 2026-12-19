import { q } from './db.js';

export interface Season {
  id: number;
  name: string;
  start_month: number;
  start_day: number;
  hours: { weekday: number; open_time: string | null; close_time: string | null; closed: boolean }[];
}

export interface OpeningException {
  day: string;
  open_time: string | null;
  close_time: string | null;
  closed: boolean;
  note: string | null;
}

export async function loadOpening(): Promise<{ seasons: Season[]; exceptions: OpeningException[] }> {
  const seasons = await q<Season>(
    `SELECT s.id, s.name, s.start_month, s.start_day,
       coalesce(json_agg(json_build_object('weekday', h.weekday, 'open_time', to_char(h.open_time, 'HH24:MI'),
         'close_time', to_char(h.close_time, 'HH24:MI'), 'closed', h.closed) ORDER BY h.weekday)
         FILTER (WHERE h.weekday IS NOT NULL), '[]') AS hours
     FROM opening_seasons s LEFT JOIN opening_hours h ON h.season_id = s.id
     GROUP BY s.id ORDER BY s.start_month, s.start_day`,
  );
  const exceptions = await q<OpeningException>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, to_char(open_time, 'HH24:MI') AS open_time,
            to_char(close_time, 'HH24:MI') AS close_time, closed, note
     FROM opening_exceptions ORDER BY day`,
  );
  return { seasons, exceptions };
}

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Season that applies to a date (YYYY-MM-DD); seasons repeat yearly. */
export function seasonFor(date: string, seasons: Season[]): Season | undefined {
  if (seasons.length === 0) return undefined;
  const [, m, d] = date.split('-').map(Number);
  const key = m * 100 + d;
  const sorted = [...seasons].sort((a, b) => a.start_month * 100 + a.start_day - (b.start_month * 100 + b.start_day));
  let found = sorted[sorted.length - 1];
  for (const s of sorted) if (s.start_month * 100 + s.start_day <= key) found = s;
  return found;
}

function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Opening hours of a business day, null = closed (or unknown). */
export function openingOn(date: string, seasons: Season[], exceptions: OpeningException[]): { open: string; close: string } | null {
  const ex = exceptions.find((e) => e.day === date);
  let open: string | null;
  let close: string | null;
  if (ex) {
    if (ex.closed) return null;
    open = ex.open_time;
    close = ex.close_time;
  } else {
    const season = seasonFor(date, seasons);
    const h = season?.hours.find((x) => x.weekday === isoWeekday(date));
    if (!h || h.closed) return null;
    open = h.open_time;
    close = h.close_time;
  }
  return open && close ? { open, close } : null;
}

/** Opening minutes of a business day (closing after midnight counts to the day it opened). */
export function openMinutesOn(date: string, seasons: Season[], exceptions: OpeningException[]): number {
  const hours = openingOn(date, seasons, exceptions);
  if (!hours) return 0;
  let minutes = toMin(hours.close) - toMin(hours.open);
  if (minutes <= 0) minutes += 24 * 60;
  return minutes;
}

export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
