import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BILL_TTL_MS, DisplayState, PAID_MS } from './display.js';

const bill = (sessionId: number, at = 0) => ({ kind: 'bill' as const, sessionId, bonusRewards: 0, asOf: new Date(at) });

test('repeating an open bill neither refreshes the screen nor changes which desk is in front', () => {
  const d = new DisplayState();
  assert.equal(d.show('a', bill(1), 1000), true);
  assert.equal(d.show('b', bill(2), 2000), true);
  assert.equal(d.show('a', bill(1), 3000), false);
  assert.deepEqual(d.entries(undefined, 3000).map((e) => e.sessionId), [2, 1]);
  assert.deepEqual(d.entries('a', 3000).map((e) => e.sessionId), [1]);
  assert.deepEqual(d.entries('unknown', 3000), []);
});

test('a newly calculated amount refreshes the screen; the future is never billed', () => {
  const d = new DisplayState();
  d.show('a', bill(1, 500), 1000);
  assert.equal(d.show('a', bill(1, 1500), 2000), true);
  d.show('a', bill(1, 99_000), 3000);
  assert.equal(d.entries('a', 3000)[0].asOf.getTime(), 3000);
});

test('closing the checkout returns to the tariffs, but the thank-you stays for a while', () => {
  const d = new DisplayState();
  d.show('a', bill(1), 1000);
  assert.equal(d.clear('a', 1100), true);
  assert.equal(d.entries(undefined, 1100).length, 0);

  d.show('a', bill(2), 2000);
  assert.equal(d.paid(2, 3000), true);
  assert.equal(d.clear('a', 3100), false);
  assert.equal(d.show('a', bill(2), 3200), false);
  assert.equal(d.entries(undefined, 3200)[0].kind, 'paid');
  assert.equal(d.entries(undefined, 3000 + PAID_MS).length, 0);
});

test('the next customer replaces the thank-you at once', () => {
  const d = new DisplayState();
  d.show('a', bill(1), 1000);
  d.paid(1, 2000);
  assert.equal(d.show('a', bill(2), 2500), true);
  assert.equal(d.entries(undefined, 2500)[0].sessionId, 2);
});

test('a bill of a desk that went away expires', () => {
  const d = new DisplayState();
  d.show('a', bill(1), 1000);
  assert.equal(d.entries(undefined, 999 + BILL_TTL_MS).length, 1);
  assert.equal(d.entries(undefined, 1000 + BILL_TTL_MS).length, 0);
});
