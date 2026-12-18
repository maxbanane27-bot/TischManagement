import { q, Queryable, pool } from './db.js';

export interface BusinessSettings {
  name: string;
  address: string;
  phone: string;
  email: string;
  uid: string;
  receiptFooter: string;
}

export interface BillingSettings {
  /** Billed time is rounded up to this many minutes */
  incrementMinutes: number;
  /** Minimum billed minutes per session */
  minimumMinutes: number;
  vatPercent: number;
  /** Max. number of cues (free + premium) per table */
  maxCues: number;
  /** Cancellation within this many minutes is free of charge */
  freeCancelMinutes: number;
  /** Sessions ending before this hour count to the previous business day */
  dayChangeHour: number;
  /** Show a reservation on the main screen this many minutes ahead */
  reservationLeadMinutes: number;
  /** Default length of a new reservation */
  reservationDefaultMinutes: number;
}

export interface BonusSettings {
  enabled: boolean;
  pointsPerHour: number;
  pointsPerSession: number;
  /** Points needed for one reward */
  redeemThresholdPoints: number;
  /** Free table minutes per reward */
  redeemMinutes: number;
}

export interface AllSettings {
  business: BusinessSettings;
  billing: BillingSettings;
  bonus: BonusSettings;
}

export const DEFAULT_SETTINGS: AllSettings = {
  business: {
    name: 'Patricks Rankweil',
    address: 'Alemannenstrasse 49, 6830 Rankweil',
    phone: '+43 5522 48928',
    email: 'office@patricks.at',
    uid: 'ATU36666201',
    receiptFooter: 'Danke für Ihren Besuch!',
  },
  billing: {
    incrementMinutes: 1,
    minimumMinutes: 0,
    vatPercent: 20,
    maxCues: 4,
    freeCancelMinutes: 10,
    dayChangeHour: 6,
    reservationLeadMinutes: 60,
    reservationDefaultMinutes: 120,
  },
  bonus: {
    enabled: true,
    pointsPerHour: 10,
    pointsPerSession: 0,
    redeemThresholdPoints: 100,
    redeemMinutes: 60,
  },
};

export async function getSettings(db: Queryable = pool): Promise<AllSettings> {
  const rows = await q<{ key: string; value: any }>('SELECT key, value FROM settings', [], db);
  const out: any = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    if (row.key in out) out[row.key] = { ...out[row.key], ...row.value };
  }
  return out as AllSettings;
}

export async function saveSetting(key: keyof AllSettings, value: unknown): Promise<void> {
  await q(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value)],
  );
}
