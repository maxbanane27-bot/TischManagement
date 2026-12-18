/**
 * Pure pricing logic (no database access) - covered by pricing.test.ts.
 *
 * Rules:
 *  - Every segment (one table within a session) is billed in completed minutes at its own hourly rate.
 *  - The session total is rounded up to the billing increment and the minimum is applied;
 *    the extra minutes are charged at the rate of the last (current) table.
 *  - Redeemed bonus minutes are deducted at the session's average price per minute.
 *  - All prices are gross (incl. VAT); the VAT share is calculated from the total.
 */

export interface SegmentInput {
  id?: number;
  tableId: number;
  tableNumber: number;
  tableTypeName: string;
  startedAt: Date;
  endedAt: Date | null;
  pricePerHourCents: number;
}

export interface ItemInput {
  id?: number;
  name: string;
  unitPriceCents: number;
  quantity: number;
  isCue: boolean;
}

export interface BillingRules {
  incrementMinutes: number;
  minimumMinutes: number;
  vatPercent: number;
}

export interface BillSegment extends SegmentInput {
  minutes: number;
  billedMinutes: number;
  costCents: number;
}

export interface BillItem extends ItemInput {
  totalCents: number;
}

export interface Bill {
  segments: BillSegment[];
  items: BillItem[];
  rawMinutes: number;
  billedMinutes: number;
  timeCents: number;
  itemsCents: number;
  bonusMinutes: number;
  discountCents: number;
  totalCents: number;
  vatPercent: number;
  vatCents: number;
  netCents: number;
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60_000));
}

export function billedMinutesFor(rawMinutes: number, rules: Pick<BillingRules, 'incrementMinutes' | 'minimumMinutes'>): number {
  const inc = Math.max(1, Math.floor(rules.incrementMinutes || 1));
  const rounded = Math.ceil(rawMinutes / inc) * inc;
  if (rawMinutes === 0 && rules.minimumMinutes <= 0) return 0;
  return Math.max(rounded, rules.minimumMinutes || 0);
}

export function computeBill(
  segments: SegmentInput[],
  items: ItemInput[],
  rules: BillingRules,
  now: Date,
  bonusMinutes = 0,
): Bill {
  const ordered = [...segments].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  const billSegments: BillSegment[] = ordered.map((s) => {
    const minutes = minutesBetween(s.startedAt, s.endedAt ?? now);
    return { ...s, minutes, billedMinutes: minutes, costCents: 0 };
  });

  const rawMinutes = billSegments.reduce((sum, s) => sum + s.minutes, 0);
  const billedMinutes = billedMinutesFor(rawMinutes, rules);
  if (billSegments.length > 0) {
    billSegments[billSegments.length - 1].billedMinutes += billedMinutes - rawMinutes;
  }
  for (const s of billSegments) {
    s.costCents = Math.round((s.billedMinutes * s.pricePerHourCents) / 60);
  }
  const timeCents = billSegments.reduce((sum, s) => sum + s.costCents, 0);

  const billItems: BillItem[] = items.map((i) => ({ ...i, totalCents: i.unitPriceCents * i.quantity }));
  const itemsCents = billItems.reduce((sum, i) => sum + i.totalCents, 0);

  const usableBonus = Math.max(0, Math.min(bonusMinutes, billedMinutes));
  const discountCents = billedMinutes > 0 ? Math.min(timeCents, Math.round((timeCents * usableBonus) / billedMinutes)) : 0;

  const totalCents = timeCents + itemsCents - discountCents;
  const vatCents = Math.round((totalCents * rules.vatPercent) / (100 + rules.vatPercent));

  return {
    segments: billSegments,
    items: billItems,
    rawMinutes,
    billedMinutes,
    timeCents,
    itemsCents,
    bonusMinutes: usableBonus,
    discountCents,
    totalCents,
    vatPercent: rules.vatPercent,
    vatCents,
    netCents: totalCents - vatCents,
  };
}

export interface BonusRules {
  enabled: boolean;
  pointsPerHour: number;
  pointsPerSession: number;
  redeemThresholdPoints: number;
  redeemMinutes: number;
}

/** Points earned for a session: only the paid (not bonus-redeemed) minutes count. */
export function bonusPointsEarned(paidMinutes: number, rules: BonusRules): number {
  if (!rules.enabled || paidMinutes <= 0) return 0;
  return Math.floor((paidMinutes / 60) * rules.pointsPerHour) + Math.max(0, Math.floor(rules.pointsPerSession));
}

/** How many rewards (each = redeemMinutes free minutes) a balance allows */
export function availableRewards(balance: number, rules: BonusRules): number {
  if (!rules.enabled || rules.redeemThresholdPoints <= 0) return 0;
  return Math.floor(balance / rules.redeemThresholdPoints);
}

/** Business date: sessions ending before dayChangeHour belong to the previous day (local time). */
export function businessDate(at: Date, dayChangeHour: number, timeZone = process.env.TZ || 'Europe/Vienna'): string {
  const shifted = new Date(at.getTime() - dayChangeHour * 3600_000);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(shifted);
  return parts; // en-CA formats as YYYY-MM-DD
}
