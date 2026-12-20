/**
 * Demo / test data: ~3 years of club activity. DEV OR TEST DATABASES ONLY - it fabricates bookings and receipts.
 *
 *   DATABASE_URL=postgres://tisch:tisch@127.0.0.1:55440/tisch TZ=Europe/Vienna \
 *     npx tsx .claude/skills/tischmanagement-dev/scripts/seed-demo.ts [--wipe] [--years 3] [--guests 150] [--seed 42]
 *
 * Needs a database that already has the app's master data (tables, categories, tariffs, accessories, opening hours) -
 * i.e. start the app once against it. Creates 7 clubs, ~25 member players and, for every open day, ~150 guests
 * (≈55 bookings) on random free tables with random accessories, table switches, bonus points, reservations and a
 * few cancellations. Billing goes through the app's own pricing code, so totals, VAT and bonus match real checkouts.
 * Receipt numbers are assigned gap-free in order of payment. Same --seed => same data.
 *
 * --wipe deletes ALL bookings, reservations, members and clubs first (refuses without it if bookings exist).
 * --append keeps existing data instead: receipt numbers continue from the current counter (so they are not in date order
 *   relative to existing receipts), member numbers already taken are skipped, upcoming reservations avoid existing ones.
 *   The receipt counter stays locked while it runs, so a checkout at the desk waits until the import has committed.
 */
import pg from 'pg';
import { computeBill, bonusPointsEarned, businessDate, type ItemInput, type SegmentInput } from '../../../../server/src/pricing.js';
import { seasonFor, type OpeningException, type Season } from '../../../../server/src/opening.js';
import { DEFAULT_SETTINGS } from '../../../../server/src/settings.js';

// ------------------------------------------------------------------ args & safety

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, def: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const YEARS = opt('years', 3);
const GUESTS_PER_DAY = opt('guests', 150);
const SEED = opt('seed', 42);
const WIPE = flag('wipe');
const APPEND = flag('append');
if (WIPE && APPEND) {
  console.error('--wipe und --append schließen sich aus.');
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL fehlt - bitte die Ziel-Datenbank ausdrücklich angeben (nur Dev/Test!).');
  process.exit(1);
}
pg.types.setTypeParser(1082, (v) => v);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, options: '-c timezone=Europe/Vienna' });

// ------------------------------------------------------------------ deterministic random

let state = SEED >>> 0 || 1;
function rnd(): number {
  // mulberry32
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const chance = (p: number) => rnd() < p;
function weighted<T>(entries: [T, number][]): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [v, w] of entries) if ((r -= w) <= 0) return v;
  return entries[entries.length - 1][0];
}
function normal(): number {
  return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
}
function poisson(mean: number): number {
  // normal approximation is fine for means of 30+
  return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal()));
}
function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ------------------------------------------------------------------ time helpers (Europe/Vienna)

const offsetFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Vienna', timeZoneName: 'longOffset' });
function viennaOffsetMin(at: Date): number {
  const name = offsetFmt.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+01:00';
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
/** Local wall time (minutes after midnight of `day`, may exceed 24 h) -> real instant */
function at(day: string, minutes: number): Date {
  const [y, mo, d] = day.split('-').map(Number);
  const guess = new Date(Date.UTC(y, mo - 1, d, 0, 0) + minutes * 60_000);
  return new Date(guess.getTime() - viennaOffsetMin(guess) * 60_000);
}
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const isoWeekday = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};
const todayVienna = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });

// ------------------------------------------------------------------ names

const FIRST = ['Lukas', 'David', 'Simon', 'Tobias', 'Florian', 'Michael', 'Stefan', 'Andreas', 'Thomas', 'Markus', 'Patrick', 'Daniel', 'Julian', 'Fabian', 'Manuel', 'Dominik', 'Christian', 'Martin', 'Johannes', 'Elias', 'Anna', 'Lena', 'Sarah', 'Laura', 'Julia', 'Katharina', 'Sophie', 'Lisa', 'Nina', 'Theresa', 'Marco', 'Kevin', 'Jakob', 'Matthias', 'Bernhard', 'Werner', 'Harald', 'Gerhard', 'Sandra', 'Melanie'];
const LAST = ['Mayer', 'Gruber', 'Huber', 'Bauer', 'Wagner', 'Moser', 'Hofer', 'Steiner', 'Berger', 'Fischer', 'Schmid', 'Winkler', 'Weber', 'Schwarz', 'Maier', 'Fritsch', 'Bösch', 'Fink', 'Rhomberg', 'Summer', 'Ender', 'Hämmerle', 'Burtscher', 'Nachbaur', 'Fussenegger', 'Lampert', 'Längle', 'Rauch', 'Marte', 'Mathis', 'Feurstein', 'Tschann', 'Breuss', 'Jenny', 'Gächter'];
const CLUBS: [string, number][] = [
  // name, weekday of the club night (1 = Monday)
  ['BC Rankweil 1986', 2],
  ['PBC Feldkirch', 3],
  ['Snooker Club Ländle', 4],
  ['1. PBC Götzis', 2],
  ['Queue Masters Bludenz', 1],
  ['BSV Dornbirn', 3],
  ['Pool Sharks Hohenems', 4],
];
const phone = () => `${pick(['0664', '0676', '0650', '0699', '0660'])} ${int(100, 999)} ${int(1000, 9999)}`;
const uniqueName = (() => {
  const used = new Set<string>();
  return () => {
    for (;;) {
      const n = [pick(FIRST), pick(LAST)] as const;
      const key = n.join(' ');
      if (!used.has(key)) {
        used.add(key);
        return n;
      }
    }
  };
})();

// ------------------------------------------------------------------ main

interface Table { id: number; number: number; type_id: number; kind: 'pool' | 'snooker' }
type Item = ItemInput & { accessoryId: number };
interface Member { id: number; first: string; last: string; category: number; clubId: number | null; clubNight: number | null; joined: string; rate: number; balance: number }

async function main() {
  await db.connect();
  const target = new URL(process.env.DATABASE_URL!);
  console.log(`Ziel: ${target.hostname}:${target.port || 5432}${target.pathname}`);

  const [{ n: existing }] = (await db.query(`SELECT count(*)::int AS n FROM sessions`)).rows;
  if (existing > 0 && !WIPE && !APPEND) {
    console.error(`Die Datenbank enthält bereits ${existing} Buchungen. Abbruch (--wipe löscht Buchungen, Reservierungen, Mitglieder und Clubs vorher; --append ergänzt).`);
    process.exit(1);
  }

  // master data written by the app's seed / admin
  const tables: Table[] = (await db.query(`SELECT bt.id, bt.number, bt.table_type_id AS type_id, tt.kind FROM billiard_tables bt JOIN table_types tt ON tt.id = bt.table_type_id WHERE bt.active AND tt.active ORDER BY bt.number`)).rows;
  const cats: { id: number; name: string; earns_bonus: boolean }[] = (await db.query(`SELECT id, name, earns_bonus FROM customer_categories WHERE active ORDER BY sort_order, id`)).rows;
  const tariffRows: { customer_category_id: number; table_type_id: number; price_per_hour_cents: number }[] = (await db.query(`SELECT * FROM tariffs`)).rows;
  const accessories: { id: number; name: string; price_cents: number; is_cue: boolean }[] = (await db.query(`SELECT id, name, price_cents, is_cue FROM accessories WHERE active ORDER BY sort_order, id`)).rows;
  const reasons: number[] = (await db.query(`SELECT id FROM cancel_reasons WHERE active ORDER BY sort_order`)).rows.map((r) => r.id);
  // names for the cancellations; invented ones if nobody has been entered yet
  const loadStaff = async () => (await db.query(`SELECT id FROM staff WHERE active ORDER BY id`)).rows.map((r) => r.id as number);
  const users: number[] = (await db.query(`SELECT id FROM users WHERE active ORDER BY role DESC, id`)).rows.map((r) => r.id); // desk users first
  const settingsRows: { key: string; value: any }[] = (await db.query(`SELECT key, value FROM settings`)).rows;
  const billing = { ...DEFAULT_SETTINGS.billing, ...(settingsRows.find((r) => r.key === 'billing')?.value ?? {}) };
  const bonus = { ...DEFAULT_SETTINGS.bonus, ...(settingsRows.find((r) => r.key === 'bonus')?.value ?? {}) };
  const seasons: Season[] = (
    await db.query(
      `SELECT s.id, s.name, to_char(s.starts_on, 'YYYY-MM-DD') AS starts_on,
         coalesce(json_agg(json_build_object('weekday', h.weekday, 'open_time', to_char(h.open_time, 'HH24:MI'),
           'close_time', to_char(h.close_time, 'HH24:MI'), 'closed', h.closed)) FILTER (WHERE h.weekday IS NOT NULL), '[]') AS hours
       FROM opening_seasons s LEFT JOIN opening_hours h ON h.season_id = s.id GROUP BY s.id`,
    )
  ).rows;
  const exceptions: OpeningException[] = (
    await db.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, to_char(open_time, 'HH24:MI') AS open_time, to_char(close_time, 'HH24:MI') AS close_time, closed, note FROM opening_exceptions`)
  ).rows;

  if (!tables.length || !cats.length || !tariffRows.length) throw new Error('Stammdaten fehlen (Tische, Kategorien, Tarife) - App einmal gegen diese Datenbank starten.');
  const price = (cat: number, type: number) => tariffRows.find((t) => t.customer_category_id === cat && t.table_type_id === type)?.price_per_hour_cents;
  const catByName = (n: string) => cats.find((c) => c.name.toLowerCase() === n.toLowerCase())?.id;
  const CAT = {
    guest: catByName('Gast') ?? cats[0].id,
    regular: catByName('Stammkunde') ?? cats[0].id,
    club: catByName('Clubmitglied') ?? cats[0].id,
    youth: catByName('Jugend') ?? cats[0].id,
  };
  const earns = (cat: number) => !!cats.find((c) => c.id === cat)?.earns_bonus;
  const cueStd = accessories.find((a) => a.is_cue && a.price_cents === 0) ?? accessories.find((a) => a.is_cue);
  const cuePremium = accessories.find((a) => a.is_cue && a !== cueStd);
  const extras = accessories.filter((a) => !a.is_cue);
  const deskUser = users[0] ?? null;
  const adminUser = users[users.length - 1] ?? null;

  function openingOf(day: string): { open: number; close: number } | null {
    const ex = exceptions.find((e) => e.day === day);
    let open: string | null | undefined, close: string | null | undefined;
    if (ex) {
      if (ex.closed) return null;
      ({ open_time: open, close_time: close } = ex);
    } else {
      const h = seasonFor(day, seasons)?.hours.find((x) => x.weekday === isoWeekday(day));
      if (!h || h.closed) return null;
      ({ open_time: open, close_time: close } = h);
    }
    if (!open || !close) return null;
    let c = toMin(close);
    if (c <= toMin(open)) c += 24 * 60;
    return { open: toMin(open), close: c };
  }

  const today = todayVienna();
  const firstDay = addDays(today, -Math.round(YEARS * 365));
  const lastDay = addDays(today, -1);

  await db.query('BEGIN');
  if (WIPE) {
    await db.query(`DELETE FROM bonus_transactions; DELETE FROM payments; DELETE FROM reservations; DELETE FROM session_items; DELETE FROM session_segments; DELETE FROM sessions; DELETE FROM members; DELETE FROM clubs; UPDATE counters SET value = 0 WHERE name = 'receipt_no';`);
  }
  // FOR UPDATE: live checkouts wait for this import instead of taking receipt numbers we are about to use
  let receiptNo: number = (await db.query(`SELECT value FROM counters WHERE name = 'receipt_no' FOR UPDATE`)).rows[0].value;
  const usedMemberNos = new Set<string>((await db.query(`SELECT member_no FROM members WHERE member_no IS NOT NULL`)).rows.map((r) => r.member_no));
  let staff = await loadStaff();
  if (!staff.length) {
    await db.query(`INSERT INTO staff (name, sort_order) VALUES ('Anna', 1), ('Markus', 2), ('Sabine', 3), ('Lukas', 4)`);
    staff = await loadStaff();
  }
  let nextMemberNo = 1001;
  const memberNo = () => {
    while (usedMemberNos.has(`M${nextMemberNo}`)) nextMemberNo++;
    return `M${nextMemberNo++}`;
  };

  // ---------------------------------------------------------------- clubs & members
  const clubIds: { id: number; night: number }[] = [];
  for (const [name, night] of CLUBS) {
    const [f, l] = uniqueName();
    const r = await db.query(
      `INSERT INTO clubs (name, contact_person, phone, email, notes, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [name, `${f} ${l}`, phone(), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')}@example.at`, `Clubabend: ${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][night - 1]}`, at(firstDay, 12 * 60)],
    );
    clubIds.push({ id: r.rows[0].id, night });
  }
  const members: Member[] = [];
  const memberCount = 25 + int(-2, 2);
  for (let i = 0; i < memberCount; i++) {
    const [first, last] = uniqueName();
    const club = i < 19 ? clubIds[i % clubIds.length] : null; // most players belong to a club
    const joined = i < 15 ? firstDay : addDays(firstDay, int(30, Math.round(YEARS * 365 * 0.8)));
    const category = club ? CAT.club : CAT.regular;
    const r = await db.query(
      `INSERT INTO members (member_no, first_name, last_name, phone, email, customer_category_id, club_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [memberNo(), first, last, phone(), chance(0.7) ? `${first}.${last}@example.at`.toLowerCase() : null, category, club?.id ?? null, at(joined, 15 * 60)],
    );
    members.push({ id: r.rows[0].id, first, last, category, clubId: club?.id ?? null, clubNight: club?.night ?? null, joined, rate: 0.06 + rnd() * 0.14, balance: 0 });
  }

  // ---------------------------------------------------------------- bookings, day by day
  const idSeq = async (seq: string, n: number): Promise<number[]> =>
    n === 0 ? [] : (await db.query(`SELECT nextval($1)::int AS id FROM generate_series(1, $2)`, [seq, n])).rows.map((r) => r.id);

  interface Planned {
    start: number; // local minutes after midnight of the business day
    minutes: number;
    persons: number;
    category: number;
    memberId: number | null;
    customerName: string | null;
    preferKind: 'pool' | 'snooker';
    reserved: boolean;
  }

  let totalSessions = 0;
  let totalGuests = 0;
  let turnedAway = 0;
  let futureReservations = 0;
  const growth = (day: string) => 0.9 + 0.2 * ((Date.parse(day) - Date.parse(firstDay)) / (Date.parse(lastDay) - Date.parse(firstDay) || 1));
  const weekdayFactor = [0, 0.7, 0.8, 0.85, 0.95, 1.3, 1.55, 0.95]; // index = ISO weekday
  const monthFactor = [0, 1.15, 1.1, 1.0, 0.9, 0.8, 0.7, 0.65, 0.7, 0.95, 1.1, 1.2, 1.25];

  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    const hours = openingOf(day);
    if (!hours) continue;
    const wd = isoWeekday(day);
    const month = Number(day.slice(5, 7));
    const span = hours.close - hours.open;
    // weekend afternoons open earlier: scale the expected guests by how long we are open
    const openFactor = Math.min(1.35, Math.max(0.5, span / 420));
    const guestsTarget = poisson(GUESTS_PER_DAY * weekdayFactor[wd] * monthFactor[month] * growth(day) * openFactor * 1.12); // ~10 % of the planned guests find no free table at peak times

    const plans: Planned[] = [];
    const arrival = (latest = 60) => {
      // triangular, peaking around 20:30 (or 40 % into the day for afternoon openings)
      const lo = hours.open, hi = Math.max(hours.open + 30, hours.close - latest);
      const mode = hours.open < 16 * 60 ? lo + (hi - lo) * 0.55 : Math.min(hi, Math.max(lo, 20.5 * 60));
      const u = rnd();
      const c = (mode - lo) / (hi - lo || 1);
      const x = u < c ? lo + Math.sqrt(u * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode));
      return Math.round(x / 5) * 5 + int(0, 4);
    };
    const duration = (kind: 'pool' | 'snooker') => {
      const m = Math.exp(Math.log(kind === 'snooker' ? 115 : 95) + 0.45 * normal());
      return Math.round(Math.min(320, Math.max(18, m)));
    };

    // member players: club nights + individual visits
    const present = members.filter((m) => m.joined <= day);
    for (const club of clubIds) {
      if (club.night !== wd) continue;
      const players = shuffle(present.filter((m) => m.clubId === club.id && chance(0.65)));
      for (let i = 0; i < players.length; i += 2) {
        const m = players[i];
        const start = Math.max(hours.open, 19 * 60 + int(0, 6) * 5);
        plans.push({ start, minutes: Math.max(60, Math.round(150 + 40 * normal())), persons: players[i + 1] ? 2 : 1, category: m.category, memberId: m.id, customerName: null, preferKind: chance(0.3) ? 'snooker' : 'pool', reserved: chance(0.5) });
      }
    }
    for (const m of present) {
      if (m.clubNight === wd || !chance(m.rate)) continue;
      const kind = chance(0.3) ? 'snooker' : 'pool';
      plans.push({ start: arrival(), minutes: duration(kind), persons: weighted([[1, 3], [2, 5], [3, 2], [4, 1]]), category: m.category, memberId: m.id, customerName: null, preferKind: kind, reserved: chance(0.15) });
    }

    // walk-in guests until the day's guest count is reached
    let guests = plans.reduce((s, p) => s + p.persons, 0);
    while (guests < guestsTarget) {
      const persons = weighted([[1, 8], [2, 42], [3, 20], [4, 19], [5, 6], [6, 5]]);
      const category = weighted([[CAT.guest, 70], [CAT.youth, wd >= 5 ? 12 : 18], [CAT.regular, 9], [CAT.club, 3]]);
      const kind = chance(0.18) ? 'snooker' : 'pool';
      plans.push({
        start: arrival(),
        minutes: duration(kind),
        persons,
        category,
        memberId: null,
        customerName: chance(0.25) ? pick(FIRST) : chance(0.1) ? `${pick(['Firma', 'Team', 'Gruppe'])} ${pick(LAST)}` : null,
        preferKind: kind,
        reserved: persons >= 4 && chance(0.25),
      });
      guests += persons;
    }
    plans.sort((a, b) => a.start - b.start);

    // assign free tables (no overlaps); groups that find no table leave again
    const freeFrom = new Map<number, number>(tables.map((t) => [t.id, 0]));
    type Built = Planned & { tableId: number; segments: SegmentInput[]; items: Item[]; end: number; cancelled: null | 'free' | 'charged'; table2?: number };
    const built: Built[] = [];
    for (const p of plans) {
      const candidates = (kind: string) => shuffle(tables.filter((t) => t.kind === kind && (freeFrom.get(t.id) ?? 0) <= p.start));
      const pool = candidates(p.preferKind);
      const table = pool[0] ?? (chance(0.5) ? candidates(p.preferKind === 'pool' ? 'snooker' : 'pool')[0] : undefined);
      if (!table) {
        turnedAway += p.persons;
        continue;
      }
      const rate = price(p.category, table.type_id);
      if (rate === undefined) continue;
      const cancelled = chance(0.012) ? 'free' : chance(0.003) ? 'charged' : null;
      let end = Math.min(p.start + (cancelled === 'free' ? int(1, Math.max(1, billing.freeCancelMinutes - 1)) : Math.max(5, p.minutes)), hours.close + int(0, 15));
      if (end <= p.start) end = p.start + 5;
      const segments: SegmentInput[] = [];
      // ~4 % switch table half way through (e.g. a snooker table became free)
      let table2: Table | undefined;
      if (!cancelled && end - p.start > 60 && chance(0.04)) {
        const mid = p.start + Math.round((end - p.start) * (0.3 + rnd() * 0.4));
        table2 = shuffle(tables.filter((t) => t.id !== table.id && (freeFrom.get(t.id) ?? 0) <= mid))[0];
        const rate2 = table2 && price(p.category, table2.type_id);
        if (table2 && rate2 !== undefined) {
          segments.push({ tableId: table.id, tableNumber: table.number, tableTypeName: table.kind, startedAt: at(day, p.start), endedAt: at(day, mid), pricePerHourCents: rate });
          segments.push({ tableId: table2.id, tableNumber: table2.number, tableTypeName: table2.kind, startedAt: at(day, mid), endedAt: at(day, end), pricePerHourCents: rate2 });
          freeFrom.set(table.id, mid + int(2, 10));
          freeFrom.set(table2.id, end + int(3, 15));
        } else table2 = undefined;
      }
      if (!table2) {
        segments.push({ tableId: table.id, tableNumber: table.number, tableTypeName: table.kind, startedAt: at(day, p.start), endedAt: at(day, end), pricePerHourCents: rate });
        freeFrom.set(table.id, end + int(3, 15));
      }
      // accessories: house cues for part of the group, sometimes premium cues and gloves (cue limit respected)
      const items: Item[] = [];
      const cueLimit = billing.maxCues;
      let cues = 0;
      if (cueStd && chance(p.memberId ? 0.25 : 0.7)) {
        const q = Math.min(cueLimit, int(1, Math.max(1, p.persons)));
        items.push({ name: cueStd.name, unitPriceCents: cueStd.price_cents, quantity: q, isCue: true, accessoryId: cueStd.id });
        cues += q;
      }
      if (cuePremium && cues < cueLimit && chance(p.memberId ? 0.05 : 0.1)) {
        const q = Math.min(cueLimit - cues, int(1, 2));
        items.push({ name: cuePremium.name, unitPriceCents: cuePremium.price_cents, quantity: q, isCue: true, accessoryId: cuePremium.id });
      }
      for (const x of extras) if (chance(0.07)) items.push({ name: x.name, unitPriceCents: x.price_cents, quantity: int(1, Math.min(2, p.persons)), isCue: false, accessoryId: x.id });
      built.push({ ...p, tableId: table.id, table2: table2?.id, segments, items, end, cancelled });
    }

    // ---- bill, assign ids/receipts in order of payment, insert
    built.sort((a, b) => a.end - b.end);
    const ids = await idSeq('sessions_id_seq', built.length);
    for (const b of built) if (b.cancelled) b.reserved = false;
    const resIds = await idSeq('reservations_id_seq', built.filter((b) => b.reserved).length);
    const sessionRows: unknown[][] = [];
    const segRows: unknown[][] = [];
    const itemRows: unknown[][] = [];
    const payRows: unknown[][] = [];
    const bonusRows: unknown[][] = [];
    const resLinked: unknown[][] = []; // reservations that turned into this booking (explicit id, linked both ways)
    const resRows: unknown[][] = [];
    const cardShare = 0.35 + 0.25 * ((Date.parse(day) - Date.parse(firstDay)) / (Date.parse(lastDay) - Date.parse(firstDay) || 1));

    built.forEach((b, i) => {
      const id = ids[i];
      const member = b.memberId ? members.find((m) => m.id === b.memberId)! : null;
      const endAt = at(day, b.end);
      const startAt = at(day, b.start);
      // redeem a free hour now and then when the balance allows it
      let rewards = 0;
      if (member && bonus.enabled && !b.cancelled && member.balance >= bonus.redeemThresholdPoints && chance(0.35)) rewards = 1;
      let bill = computeBill(b.segments, b.items, billing, endAt, rewards * bonus.redeemMinutes);
      const rewardsUsed = bonus.redeemMinutes > 0 ? Math.ceil(bill.bonusMinutes / bonus.redeemMinutes) : 0;
      const pointsRedeemed = rewardsUsed * bonus.redeemThresholdPoints;
      let earned = 0;
      if (member && !b.cancelled && earns(b.category)) earned = bonusPointsEarned(bill.billedMinutes - bill.bonusMinutes, bonus);
      if (b.cancelled === 'free') bill = { ...bill, timeCents: 0, itemsCents: 0, discountCents: 0, totalCents: 0, vatCents: 0, netCents: 0 };
      const status = b.cancelled ? 'cancelled' : 'finished';
      const charged = bill.totalCents > 0 || status === 'finished';
      const receipt = charged ? ++receiptNo : null;
      const method = b.cancelled === 'free' ? null : bill.totalCents === 0 ? 'bar' : chance(cardShare) ? 'karte' : 'bar';
      const user = chance(0.9) ? deskUser : adminUser;
      const resId = b.reserved ? resIds[resLinked.length] : null;
      sessionRows.push([
        id, status, b.category, b.memberId, b.customerName, b.persons, resId, startAt, endAt, businessDate(endAt, billing.dayChangeHour), user, user,
        bill.billedMinutes, bill.timeCents, bill.itemsCents, bill.discountCents, bill.bonusMinutes, pointsRedeemed, earned, bill.totalCents,
        bill.vatPercent, method, method ? endAt : null, receipt, b.cancelled ? pick(reasons) : null, b.cancelled ? staff[(id * 7 + (id >> 3)) % staff.length] : null,
      ]);
      bill.segments.forEach((s) =>
        segRows.push([id, s.tableId, s.startedAt, s.endedAt, s.pricePerHourCents, s.billedMinutes, b.cancelled === 'free' ? 0 : s.costCents]),
      );
      b.items.forEach((it) => itemRows.push([id, it.accessoryId, it.name, it.isCue, it.unitPriceCents, it.quantity, new Date(startAt.getTime() + int(0, 3) * 60_000), user]));
      if (method && bill.totalCents > 0) payRows.push([id, method, bill.totalCents, endAt, user]);
      if (member && pointsRedeemed > 0) {
        member.balance -= pointsRedeemed;
        bonusRows.push([member.id, id, -pointsRedeemed, 'redeem', `${bill.bonusMinutes} Freiminuten eingelöst`, endAt, user]);
      }
      if (member && earned > 0) {
        member.balance += earned;
        bonusRows.push([member.id, id, earned, 'earn', `${bill.billedMinutes - bill.bonusMinutes} Minuten gespielt`, endAt, user]);
      }
      if (b.reserved) {
        const name = member ? `${member.first} ${member.last}` : b.customerName ?? `${pick(FIRST)} ${pick(LAST)}`;
        const created = new Date(startAt.getTime() - int(2, 240) * 3600_000);
        resLinked.push([resId, b.tableId, name, chance(0.8) ? phone() : null, b.memberId, b.persons, at(day, Math.floor(b.start / 15) * 15), at(day, Math.floor(b.start / 15) * 15 + billing.reservationDefaultMinutes), null, 'checked_in', id, deskUser, created]);
      }
    });
    // a few reservations that never turned into a booking
    for (let k = 0; k < (wd >= 5 ? 2 : 1); k++) {
      if (!chance(0.35)) continue;
      const t = pick(tables);
      const s = Math.floor(arrival() / 15) * 15;
      const who = [`${pick(FIRST)} ${pick(LAST)}`, phone(), null, int(2, 6)];
      const note = chance(0.3) ? 'Geburtstag' : null;
      const status = chance(0.5) ? 'no_show' : 'cancelled';
      resRows.push([t.id, ...who, at(day, s), at(day, s + billing.reservationDefaultMinutes), note, status, null, deskUser, at(addDays(day, -int(1, 7)), 18 * 60), status === 'cancelled' ? staff[(s + k) % staff.length] : null, status === 'cancelled' ? at(day, s - 120) : null]);
    }

    await insert('sessions', ['id', 'status', 'customer_category_id', 'member_id', 'customer_name', 'persons', 'reservation_id', 'started_at', 'ended_at', 'business_date', 'started_by', 'ended_by', 'billed_minutes', 'time_cents', 'items_cents', 'discount_cents', 'bonus_minutes_redeemed', 'bonus_points_redeemed', 'bonus_points_earned', 'total_cents', 'vat_percent', 'payment_method', 'paid_at', 'receipt_no', 'cancel_reason_id', 'cancelled_by_staff_id'], sessionRows);
    await insert('session_segments', ['session_id', 'table_id', 'started_at', 'ended_at', 'price_per_hour_cents', 'minutes', 'cost_cents'], segRows);
    await insert('session_items', ['session_id', 'accessory_id', 'name', 'is_cue', 'unit_price_cents', 'quantity', 'added_at', 'added_by'], itemRows);
    await insert('payments', ['session_id', 'method', 'amount_cents', 'created_at', 'created_by'], payRows);
    await insert('bonus_transactions', ['member_id', 'session_id', 'points', 'kind', 'note', 'created_at', 'created_by'], bonusRows);
    await insert('reservations', ['id', 'table_id', 'customer_name', 'phone', 'member_id', 'persons', 'starts_at', 'ends_at', 'notes', 'status', 'session_id', 'created_by', 'created_at'], resLinked);
    await insert('reservations', ['table_id', 'customer_name', 'phone', 'member_id', 'persons', 'starts_at', 'ends_at', 'notes', 'status', 'session_id', 'created_by', 'created_at', 'cancelled_by_staff_id', 'cancelled_at'], resRows);

    totalSessions += built.length;
    totalGuests += built.reduce((s, b) => s + b.persons, 0);
    if (day.endsWith('-01')) process.stdout.write(`\r${day}  ${totalSessions} Buchungen …`);
  }

  // ---------------------------------------------------------------- upcoming reservations (next 3 weeks)
  const taken = new Map<number, [number, number][]>();
  for (const r of (await db.query(`SELECT table_id, starts_at, ends_at FROM reservations WHERE status = 'booked' AND ends_at > now()`)).rows) {
    taken.set(r.table_id, [...(taken.get(r.table_id) ?? []), [new Date(r.starts_at).getTime(), new Date(r.ends_at).getTime()]]);
  }
  for (let d = 0; d < 21; d++) {
    const day = addDays(today, d);
    const hours = openingOf(day);
    if (!hours) continue;
    const rows: unknown[][] = [];
    for (let k = 0; k < int(2, isoWeekday(day) >= 5 ? 9 : 5); k++) {
      const t = pick(tables);
      const start = Math.floor((hours.open + int(0, Math.max(0, hours.close - hours.open - 120))) / 15) * 15;
      const s = at(day, start).getTime(), e = at(day, start + billing.reservationDefaultMinutes).getTime();
      if (s < Date.now()) continue;
      const list = taken.get(t.id) ?? [];
      if (list.some(([a, b]) => s < b && e > a)) continue;
      list.push([s, e]);
      taken.set(t.id, list);
      const m = chance(0.3) ? pick(members) : null;
      rows.push([t.id, m ? `${m.first} ${m.last}` : `${pick(FIRST)} ${pick(LAST)}`, chance(0.85) ? phone() : null, m?.id ?? null, int(2, 6), new Date(s), new Date(e), chance(0.2) ? pick(['Geburtstag', 'Firmenfeier', 'Training', 'bitte Snooker-Queues herrichten']) : null, 'booked', null, deskUser, new Date()]);
    }
    await insert('reservations', ['table_id', 'customer_name', 'phone', 'member_id', 'persons', 'starts_at', 'ends_at', 'notes', 'status', 'session_id', 'created_by', 'created_at'], rows);
    futureReservations += rows.length;
  }

  await db.query(`UPDATE counters SET value = $1 WHERE name = 'receipt_no'`, [receiptNo]);
  await db.query('COMMIT');

  const days = Math.round((Date.parse(lastDay) - Date.parse(firstDay)) / 86_400_000) + 1;
  console.log(`\rFertig: ${firstDay} – ${lastDay} (${days} Tage)                         `);
  console.log(`  Clubs: ${clubIds.length}, Mitglieder: ${members.length}`);
  console.log(`  Buchungen: ${totalSessions}, Gäste: ${totalGuests} (Ø ${(totalGuests / days).toFixed(0)} pro Kalendertag), abgewiesen (kein Tisch frei): ${turnedAway}`);
  console.log(`  Letzte Belegnummer: ${receiptNo}, künftige Reservierungen: ${futureReservations}`);
  await db.end();
}

async function insert(table: string, cols: string[], rows: unknown[][]) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const vals: unknown[] = [];
    const tuples = chunk.map((r) => `(${r.map((v) => (vals.push(v), `$${vals.length}`)).join(',')})`);
    await db.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${tuples.join(',')}`, vals);
  }
}

main().catch(async (e) => {
  console.error('\n', e);
  try {
    await db.query('ROLLBACK');
  } catch {
    /* ignore */
  }
  process.exit(1);
});
