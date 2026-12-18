import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBill, billedMinutesFor, bonusPointsEarned, availableRewards, businessDate, SegmentInput } from './pricing.js';

const t0 = new Date('2026-12-18T17:00:00Z');
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
const rules = { incrementMinutes: 1, minimumMinutes: 0, vatPercent: 20 };

const seg = (startMin: number, endMin: number | null, rate: number, nr = 1): SegmentInput => ({
  tableId: nr,
  tableNumber: nr,
  tableTypeName: 'Pool',
  startedAt: at(startMin),
  endedAt: endMin === null ? null : at(endMin),
  pricePerHourCents: rate,
});

test('single table, 90 minutes at 10 €/h = 15 €', () => {
  const bill = computeBill([seg(0, 90, 1000)], [], rules, at(200));
  assert.equal(bill.billedMinutes, 90);
  assert.equal(bill.timeCents, 1500);
  assert.equal(bill.totalCents, 1500);
  assert.equal(bill.vatCents, 250);
  assert.equal(bill.netCents, 1250);
});

test('running segment uses "now"', () => {
  const bill = computeBill([seg(0, null, 1200)], [], rules, at(30.9));
  assert.equal(bill.rawMinutes, 30);
  assert.equal(bill.timeCents, 600);
});

test('table switch: pool 30 min @10€ + snooker 60 min @14€ add up', () => {
  const bill = computeBill([seg(30, 90, 1400, 2), seg(0, 30, 1000, 1)], [], rules, at(100));
  assert.deepEqual(bill.segments.map((s) => s.tableNumber), [1, 2]);
  assert.equal(bill.timeCents, 500 + 1400);
});

test('increment rounding charges extra minutes at the last table rate', () => {
  const r = { ...rules, incrementMinutes: 15 };
  const bill = computeBill([seg(0, 20, 1000, 1), seg(20, 50, 1200, 2)], [], r, at(60));
  assert.equal(bill.rawMinutes, 50);
  assert.equal(bill.billedMinutes, 60);
  assert.equal(bill.segments[1].billedMinutes, 40);
  assert.equal(bill.timeCents, Math.round((20 * 1000) / 60) + 800);
});

test('minimum minutes', () => {
  assert.equal(billedMinutesFor(5, { incrementMinutes: 1, minimumMinutes: 30 }), 30);
  assert.equal(billedMinutesFor(0, { incrementMinutes: 1, minimumMinutes: 0 }), 0);
  assert.equal(billedMinutesFor(31, { incrementMinutes: 30, minimumMinutes: 0 }), 60);
});

test('accessories are added', () => {
  const bill = computeBill([seg(0, 60, 1000)], [{ name: 'Premium-Queue', unitPriceCents: 300, quantity: 2, isCue: true }], rules, at(60));
  assert.equal(bill.itemsCents, 600);
  assert.equal(bill.totalCents, 1600);
});

test('bonus minutes reduce only table time, capped at billed time', () => {
  const bill = computeBill([seg(0, 120, 1000)], [{ name: 'X', unitPriceCents: 300, quantity: 1, isCue: false }], rules, at(120), 60);
  assert.equal(bill.discountCents, 1000);
  assert.equal(bill.totalCents, 2000 + 300 - 1000);
  const capped = computeBill([seg(0, 30, 1000)], [], rules, at(30), 60);
  assert.equal(capped.bonusMinutes, 30);
  assert.equal(capped.totalCents, 0);
});

test('bonus points', () => {
  const r = { enabled: true, pointsPerHour: 10, pointsPerSession: 2, redeemThresholdPoints: 100, redeemMinutes: 60 };
  assert.equal(bonusPointsEarned(90, r), 15 + 2);
  assert.equal(bonusPointsEarned(0, r), 0);
  assert.equal(bonusPointsEarned(90, { ...r, enabled: false }), 0);
  assert.equal(availableRewards(250, r), 2);
});

test('business date shifts early-morning sessions to the previous day', () => {
  assert.equal(businessDate(new Date('2026-12-19T00:30:00Z'), 6, 'Europe/Vienna'), '2026-12-18'); // 01:30 local
  assert.equal(businessDate(new Date('2026-12-19T06:30:00Z'), 6, 'Europe/Vienna'), '2026-12-19'); // 07:30 local
});
