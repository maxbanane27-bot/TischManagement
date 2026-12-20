export const TZ = 'Europe/Vienna';

const eur = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });

export const euro = (cents: number | null | undefined) => eur.format((cents ?? 0) / 100);

export const fmtTime = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '–';

export const fmtDate = (d: string | Date | null | undefined) => {
  if (!d) return '–';
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);
  return date.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ });
};

export const fmtDateTime = (d: string | Date | null | undefined) => (d ? `${fmtDate(d)} ${fmtTime(d)}` : '–');

export const fmtWeekdayDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('de-AT', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

/** "95 Min." - running time is shown in minutes only */
export const fmtMinutes = (m: number | null | undefined) => `${m ?? 0} Min.`;

/** "1 Std. 35 Min." for longer durations in reports */
export const fmtDuration = (m: number | null | undefined) => {
  const v = m ?? 0;
  const h = Math.floor(v / 60);
  return h > 0 ? `${h} Std. ${v % 60} Min.` : `${v} Min.`;
};

export const fmtHours = (m: number | null | undefined) =>
  `${((m ?? 0) / 60).toLocaleString('de-AT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} Std.`;

export const fmtPercent = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? '–' : `${v.toLocaleString('de-AT', { maximumFractionDigits: digits, minimumFractionDigits: digits })} %`;

export const paymentLabel: Record<string, string> = { bar: 'Bar', karte: 'Karte', sonstige: 'Sonstige' };
export const statusLabel: Record<string, string> = { running: 'Läuft', finished: 'Bezahlt', cancelled: 'Storniert' };

/** Local date as YYYY-MM-DD */
export function isoDate(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Current business date (before the day-change hour it is still "yesterday") */
export function businessToday(dayChangeHour: number): string {
  return isoDate(new Date(Date.now() - dayChangeHour * 3600_000));
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const isEmail = (v: string | null | undefined) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((v ?? '').trim());

/** Parse a "12,50" style euro input into cents */
export function parseEuro(input: string): number | null {
  const v = input.replace(/\s|€/g, '').replace(/\./g, '').replace(',', '.');
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const centsToInput = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));

export const minutesSince = (start: string | Date, now: number) => Math.max(0, Math.floor((now - new Date(start).getTime()) / 60_000));
