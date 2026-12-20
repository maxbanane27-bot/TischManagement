import type pg from 'pg';
import { one, q, Queryable, pool, tx } from './db.js';
import { getSettings } from './settings.js';
import { availableRewards, Bill, bonusPointsEarned, businessDate, computeBill, ItemInput, SegmentInput } from './pricing.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface SessionRow {
  id: number;
  status: 'running' | 'finished' | 'cancelled';
  customer_category_id: number;
  category_name: string;
  member_id: number | null;
  member_name: string | null;
  member_no: string | null;
  member_has_photo: boolean | null;
  club_name: string | null;
  customer_name: string | null;
  persons: number;
  notes: string | null;
  started_at: Date;
  ended_at: Date | null;
  business_date: string | null;
  payment_method: string | null;
  receipt_no: number | null;
  cancel_reason: string | null;
  cancel_note: string | null;
  cancelled_by_name: string | null;
  total_cents: number | null;
  bonus_points_earned: number | null;
  bonus_points_redeemed: number | null;
  bonus_minutes_redeemed: number | null;
  started_by_name: string | null;
  ended_by_name: string | null;
}

const SESSION_SELECT = `
  SELECT s.*, cc.name AS category_name,
         CASE WHEN m.id IS NULL THEN NULL ELSE m.first_name || ' ' || m.last_name END AS member_name,
         m.member_no, (m.photo IS NOT NULL) AS member_has_photo, cl.name AS club_name, cr.label AS cancel_reason,
         u1.display_name AS started_by_name, u2.display_name AS ended_by_name, st.name AS cancelled_by_name
  FROM sessions s
  JOIN customer_categories cc ON cc.id = s.customer_category_id
  LEFT JOIN members m ON m.id = s.member_id
  LEFT JOIN clubs cl ON cl.id = m.club_id
  LEFT JOIN cancel_reasons cr ON cr.id = s.cancel_reason_id
  LEFT JOIN users u1 ON u1.id = s.started_by
  LEFT JOIN users u2 ON u2.id = s.ended_by
  LEFT JOIN staff st ON st.id = s.cancelled_by_staff_id`;

export async function getSessionRow(id: number, db: Queryable = pool): Promise<SessionRow> {
  const row = await one<SessionRow>(`${SESSION_SELECT} WHERE s.id = $1`, [id], db);
  if (!row) throw new HttpError(404, 'Buchung nicht gefunden');
  return row;
}

export async function loadSegments(sessionId: number, db: Queryable = pool): Promise<(SegmentInput & { id: number })[]> {
  const rows = await q(
    `SELECT sg.id, sg.table_id, bt.number, tt.name AS type_name, sg.started_at, sg.ended_at, sg.price_per_hour_cents
     FROM session_segments sg
     JOIN billiard_tables bt ON bt.id = sg.table_id
     JOIN table_types tt ON tt.id = bt.table_type_id
     WHERE sg.session_id = $1 ORDER BY sg.started_at, sg.id`,
    [sessionId],
    db,
  );
  return rows.map((r) => ({
    id: r.id,
    tableId: r.table_id,
    tableNumber: r.number,
    tableTypeName: r.type_name,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    pricePerHourCents: r.price_per_hour_cents,
  }));
}

export async function loadItems(sessionId: number, db: Queryable = pool): Promise<(ItemInput & { id: number; addedAt: Date })[]> {
  const rows = await q(
    `SELECT id, name, unit_price_cents, quantity, is_cue, added_at FROM session_items WHERE session_id = $1 ORDER BY added_at, id`,
    [sessionId],
    db,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, unitPriceCents: r.unit_price_cents, quantity: r.quantity, isCue: r.is_cue, addedAt: r.added_at }));
}

export async function memberBalance(memberId: number, db: Queryable = pool): Promise<number> {
  const r = await one<{ b: number }>('SELECT coalesce(sum(points), 0)::int AS b FROM bonus_transactions WHERE member_id = $1', [memberId], db);
  return r?.b ?? 0;
}

async function tariffFor(categoryId: number, tableId: number, db: Queryable): Promise<number> {
  const row = await one<{ price: number | null; cat: string; type: string }>(
    `SELECT t.price_per_hour_cents AS price, cc.name AS cat, tt.name AS type
     FROM billiard_tables bt
     JOIN table_types tt ON tt.id = bt.table_type_id
     JOIN customer_categories cc ON cc.id = $1
     LEFT JOIN tariffs t ON t.table_type_id = bt.table_type_id AND t.customer_category_id = cc.id
     WHERE bt.id = $2`,
    [categoryId, tableId],
    db,
  );
  if (!row) throw new HttpError(400, 'Tisch oder Kundenkategorie unbekannt');
  if (row.price === null) throw new HttpError(400, `Kein Tarif für „${row.cat}“ / „${row.type}“ hinterlegt (Verwaltung > Tarife)`);
  return row.price;
}

/** Full view of a session including the current (or final) bill. */
export async function sessionDetail(id: number, opts: { bonusRewards?: number; now?: Date } = {}, db: Queryable = pool) {
  const settings = await getSettings(db);
  const session = await getSessionRow(id, db);
  const segments = await loadSegments(id, db);
  const items = await loadItems(id, db);
  const now = opts.now ?? session.ended_at ?? new Date();

  let bonusMinutes = session.bonus_minutes_redeemed ?? 0;
  let balance = 0;
  let rewardsAvailable = 0;
  let canEarn = false;
  if (session.member_id) {
    balance = await memberBalance(session.member_id, db);
    rewardsAvailable = availableRewards(balance, settings.bonus);
    const cat = await one<{ earns_bonus: boolean }>('SELECT earns_bonus FROM customer_categories WHERE id = $1', [session.customer_category_id], db);
    canEarn = !!cat?.earns_bonus;
  }
  if (session.status === 'running' && opts.bonusRewards) {
    const rewards = Math.min(opts.bonusRewards, rewardsAvailable);
    bonusMinutes = rewards * settings.bonus.redeemMinutes;
  }

  const bill = computeBill(segments, items, { ...settings.billing }, now, bonusMinutes);
  const pointsPreview = canEarn ? bonusPointsEarned(bill.billedMinutes - bill.bonusMinutes, settings.bonus) : 0;

  return {
    session,
    bill,
    items,
    bonus: {
      enabled: settings.bonus.enabled && !!session.member_id,
      balance,
      rewardsAvailable,
      redeemMinutes: settings.bonus.redeemMinutes,
      thresholdPoints: settings.bonus.redeemThresholdPoints,
      canEarn,
      pointsPreview: session.status === 'running' ? pointsPreview : session.bonus_points_earned ?? 0,
    },
    freeCancelMinutes: settings.billing.freeCancelMinutes,
    serverTime: new Date(),
  };
}

export interface StartInput {
  tableId: number;
  categoryId: number;
  memberId?: number | null;
  customerName?: string | null;
  persons: number;
  notes?: string | null;
  reservationId?: number | null;
  items?: { accessoryId: number; quantity: number }[];
}

async function assertTableFree(tableId: number, db: Queryable) {
  const table = await one<{ active: boolean; number: number }>('SELECT active, number FROM billiard_tables WHERE id = $1', [tableId], db);
  if (!table) throw new HttpError(404, 'Tisch nicht gefunden');
  if (!table.active) throw new HttpError(400, `Tisch ${table.number} ist deaktiviert`);
  const busy = await one('SELECT 1 FROM session_segments WHERE table_id = $1 AND ended_at IS NULL', [tableId], db);
  if (busy) throw new HttpError(409, `Tisch ${table.number} ist bereits belegt`);
}

async function addItemsTx(c: pg.PoolClient, sessionId: number, items: { accessoryId: number; quantity: number }[], userId: number) {
  if (!items.length) return;
  const settings = await getSettings(c);
  const current = await one<{ n: number }>(
    'SELECT coalesce(sum(quantity), 0)::int AS n FROM session_items WHERE session_id = $1 AND is_cue',
    [sessionId],
    c,
  );
  let cues = current?.n ?? 0;
  for (const it of items) {
    if (it.quantity <= 0) continue;
    const acc = await one<{ name: string; price_cents: number; is_cue: boolean; active: boolean }>(
      'SELECT name, price_cents, is_cue, active FROM accessories WHERE id = $1',
      [it.accessoryId],
      c,
    );
    if (!acc || !acc.active) throw new HttpError(400, 'Zubehör nicht verfügbar');
    if (acc.is_cue) cues += it.quantity;
    if (cues > settings.billing.maxCues) throw new HttpError(400, `Maximal ${settings.billing.maxCues} Queues pro Tisch`);
    await c.query(
      `INSERT INTO session_items (session_id, accessory_id, name, is_cue, unit_price_cents, quantity, added_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [sessionId, it.accessoryId, acc.name, acc.is_cue, acc.price_cents, it.quantity, userId],
    );
  }
}

export async function startSession(input: StartInput, userId: number): Promise<number> {
  return tx(async (c) => {
    await assertTableFree(input.tableId, c);
    let categoryId = input.categoryId;
    if (input.memberId) {
      const m = await one<{ active: boolean }>('SELECT active FROM members WHERE id = $1', [input.memberId], c);
      if (!m) throw new HttpError(400, 'Mitglied nicht gefunden');
    }
    const price = await tariffFor(categoryId, input.tableId, c);
    const s = await one<{ id: number }>(
      `INSERT INTO sessions (status, customer_category_id, member_id, customer_name, persons, notes, reservation_id, started_by)
       VALUES ('running', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [categoryId, input.memberId ?? null, input.customerName?.trim() || null, input.persons, input.notes ?? null, input.reservationId ?? null, userId],
      c,
    );
    const sessionId = s!.id;
    await c.query(
      `INSERT INTO session_segments (session_id, table_id, started_at, price_per_hour_cents) SELECT $1, $2, started_at, $3 FROM sessions WHERE id = $1`,
      [sessionId, input.tableId, price],
    );
    await addItemsTx(c, sessionId, input.items ?? [], userId);
    if (input.reservationId) {
      await c.query(`UPDATE reservations SET status = 'checked_in', session_id = $1 WHERE id = $2`, [sessionId, input.reservationId]);
    }
    return sessionId;
  });
}

async function lockRunning(c: pg.PoolClient, sessionId: number) {
  const s = await one<{ status: string }>('SELECT status FROM sessions WHERE id = $1 FOR UPDATE', [sessionId], c);
  if (!s) throw new HttpError(404, 'Buchung nicht gefunden');
  if (s.status !== 'running') throw new HttpError(409, 'Diese Buchung ist bereits abgeschlossen');
}

export async function addItems(sessionId: number, items: { accessoryId: number; quantity: number }[], userId: number) {
  await tx(async (c) => {
    await lockRunning(c, sessionId);
    await addItemsTx(c, sessionId, items, userId);
  });
}

export async function removeItem(sessionId: number, itemId: number) {
  await tx(async (c) => {
    await lockRunning(c, sessionId);
    const r = await c.query('DELETE FROM session_items WHERE id = $1 AND session_id = $2', [itemId, sessionId]);
    if (r.rowCount === 0) throw new HttpError(404, 'Position nicht gefunden');
  });
}

export async function updateSession(
  sessionId: number,
  patch: { persons?: number; categoryId?: number; memberId?: number | null; customerName?: string | null; notes?: string | null },
) {
  await tx(async (c) => {
    await lockRunning(c, sessionId);
    const sets: string[] = [];
    const vals: unknown[] = [];
    const add = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (patch.persons !== undefined) add('persons', patch.persons);
    if (patch.categoryId !== undefined) add('customer_category_id', patch.categoryId);
    if (patch.memberId !== undefined) add('member_id', patch.memberId);
    if (patch.customerName !== undefined) add('customer_name', patch.customerName?.trim() || null);
    if (patch.notes !== undefined) add('notes', patch.notes);
    if (sets.length) {
      vals.push(sessionId);
      await c.query(`UPDATE sessions SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    }
    if (patch.categoryId !== undefined) {
      // Category was corrected: re-price all tables of this session with the new category
      const segs = await q<{ id: number; table_id: number }>('SELECT id, table_id FROM session_segments WHERE session_id = $1', [sessionId], c);
      for (const sg of segs) {
        const price = await tariffFor(patch.categoryId, sg.table_id, c);
        await c.query('UPDATE session_segments SET price_per_hour_cents = $1 WHERE id = $2', [price, sg.id]);
      }
    }
  });
}

export async function switchTable(sessionId: number, toTableId: number) {
  await tx(async (c) => {
    await lockRunning(c, sessionId);
    await assertTableFree(toTableId, c);
    const s = await one<{ customer_category_id: number }>('SELECT customer_category_id FROM sessions WHERE id = $1', [sessionId], c);
    const price = await tariffFor(s!.customer_category_id, toTableId, c);
    const now = new Date();
    await c.query(`UPDATE session_segments SET ended_at = $2 WHERE session_id = $1 AND ended_at IS NULL`, [sessionId, now]);
    await c.query(
      `INSERT INTO session_segments (session_id, table_id, started_at, price_per_hour_cents) VALUES ($1, $2, $3, $4)`,
      [sessionId, toTableId, now, price],
    );
  });
}

async function finalize(
  c: pg.PoolClient,
  sessionId: number,
  bill: Bill,
  now: Date,
  status: 'finished' | 'cancelled',
  extra: { paymentMethod: string | null; userId: number; pointsEarned: number; pointsRedeemed: number; cancelReasonId?: number; cancelNote?: string | null; cancelledByStaffId?: number | null },
) {
  const settings = await getSettings(c);
  for (const sg of bill.segments) {
    await c.query(
      `UPDATE session_segments SET ended_at = coalesce(ended_at, $2), minutes = $3, cost_cents = $4 WHERE id = $1`,
      [sg.id, now, sg.billedMinutes, status === 'cancelled' && bill.totalCents === 0 ? 0 : sg.costCents],
    );
  }
  const charged = bill.totalCents > 0 || status === 'finished';
  const receipt = charged ? await one<{ n: number }>(`UPDATE counters SET value = value + 1 WHERE name = 'receipt_no' RETURNING value AS n`, [], c) : undefined;
  await c.query(
    `UPDATE sessions SET status = $2, ended_at = $3::timestamptz, business_date = $4, ended_by = $5,
       billed_minutes = $6, time_cents = $7, items_cents = $8, discount_cents = $9, bonus_minutes_redeemed = $10,
       bonus_points_redeemed = $11, bonus_points_earned = $12, total_cents = $13, vat_percent = $14,
       payment_method = $15, paid_at = CASE WHEN $15::text IS NULL THEN NULL ELSE $3::timestamptz END, receipt_no = $16,
       cancel_reason_id = $17, cancel_note = $18, cancelled_by_staff_id = $19
     WHERE id = $1`,
    [
      sessionId, status, now, businessDate(now, settings.billing.dayChangeHour), extra.userId,
      bill.billedMinutes, bill.timeCents, bill.itemsCents, bill.discountCents, bill.bonusMinutes,
      extra.pointsRedeemed, extra.pointsEarned, bill.totalCents, bill.vatPercent,
      extra.paymentMethod, receipt?.n ?? null, extra.cancelReasonId ?? null, extra.cancelNote ?? null, extra.cancelledByStaffId ?? null,
    ],
  );
  if (extra.paymentMethod && bill.totalCents > 0) {
    await c.query(`INSERT INTO payments (session_id, method, amount_cents, created_by) VALUES ($1, $2, $3, $4)`, [
      sessionId, extra.paymentMethod, bill.totalCents, extra.userId,
    ]);
  }
}

export async function checkout(sessionId: number, input: { paymentMethod: 'bar' | 'karte' | 'sonstige'; bonusRewards: number }, userId: number) {
  return tx(async (c) => {
    await lockRunning(c, sessionId);
    const settings = await getSettings(c);
    const now = new Date();
    const session = await getSessionRow(sessionId, c);
    const segments = await loadSegments(sessionId, c);
    const items = await loadItems(sessionId, c);

    let rewards = 0;
    let earned = 0;
    if (session.member_id && settings.bonus.enabled) {
      const balance = await memberBalance(session.member_id, c);
      rewards = Math.max(0, Math.min(input.bonusRewards || 0, availableRewards(balance, settings.bonus)));
    } else if (input.bonusRewards > 0) {
      throw new HttpError(400, 'Bonuspunkte können nur für Mitglieder eingelöst werden');
    }
    const bill = computeBill(segments, items, settings.billing, now, rewards * settings.bonus.redeemMinutes);
    // Only as many rewards as actually needed are charged in points
    const rewardsUsed = settings.bonus.redeemMinutes > 0 ? Math.ceil(bill.bonusMinutes / settings.bonus.redeemMinutes) : 0;
    const pointsRedeemed = rewardsUsed * settings.bonus.redeemThresholdPoints;

    if (session.member_id) {
      const cat = await one<{ earns_bonus: boolean }>('SELECT earns_bonus FROM customer_categories WHERE id = $1', [session.customer_category_id], c);
      if (cat?.earns_bonus) earned = bonusPointsEarned(bill.billedMinutes - bill.bonusMinutes, settings.bonus);
    }

    await finalize(c, sessionId, bill, now, 'finished', {
      paymentMethod: input.paymentMethod,
      userId,
      pointsEarned: earned,
      pointsRedeemed,
    });
    if (session.member_id && pointsRedeemed > 0) {
      await c.query(
        `INSERT INTO bonus_transactions (member_id, session_id, points, kind, note, created_by) VALUES ($1, $2, $3, 'redeem', $4, $5)`,
        [session.member_id, sessionId, -pointsRedeemed, `${bill.bonusMinutes} Freiminuten eingelöst`, userId],
      );
    }
    if (session.member_id && earned > 0) {
      await c.query(
        `INSERT INTO bonus_transactions (member_id, session_id, points, kind, note, created_by) VALUES ($1, $2, $3, 'earn', $4, $5)`,
        [session.member_id, sessionId, earned, `${bill.billedMinutes - bill.bonusMinutes} Minuten gespielt`, userId],
      );
    }
    return sessionId;
  });
}

/**
 * Who cancels a running table? A name from the desk team is required as soon as there are names to choose from
 * (an empty list must not block the desk).
 */
async function cancellingStaff(staffId: number | null | undefined, db: Queryable = pool): Promise<number | null> {
  const team = await q<{ id: number }>('SELECT id FROM staff WHERE active', [], db);
  if (team.length === 0) return null;
  if (!team.some((s) => s.id === staffId)) throw new HttpError(400, 'Bitte auswählen, wer storniert');
  return staffId!;
}

export async function cancelSession(
  sessionId: number,
  input: { reasonId: number; staffId?: number | null; note?: string | null; charge: boolean; paymentMethod?: 'bar' | 'karte' | 'sonstige' },
  userId: number,
) {
  return tx(async (c) => {
    await lockRunning(c, sessionId);
    const settings = await getSettings(c);
    const reason = await one('SELECT 1 FROM cancel_reasons WHERE id = $1', [input.reasonId], c);
    if (!reason) throw new HttpError(400, 'Bitte einen Stornogrund auswählen');
    const cancelledByStaffId = await cancellingStaff(input.staffId, c);
    const now = new Date();
    const segments = await loadSegments(sessionId, c);
    const items = await loadItems(sessionId, c);
    let bill = computeBill(segments, items, settings.billing, now);
    if (!input.charge) {
      bill = { ...bill, timeCents: 0, itemsCents: 0, discountCents: 0, totalCents: 0, vatCents: 0, netCents: 0 };
    } else if (!input.paymentMethod) {
      throw new HttpError(400, 'Bitte eine Zahlungsart wählen');
    }
    await finalize(c, sessionId, bill, now, 'cancelled', {
      paymentMethod: input.charge ? input.paymentMethod! : null,
      userId,
      pointsEarned: 0,
      pointsRedeemed: 0,
      cancelReasonId: input.reasonId,
      cancelNote: input.note ?? null,
      cancelledByStaffId,
    });
    await c.query(`UPDATE reservations SET status = 'booked', session_id = NULL WHERE session_id = $1`, [sessionId]);
    return sessionId;
  });
}
