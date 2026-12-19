import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingOn, openMinutesOn, seasonFor, Season } from './opening.js';

const week = (open: string, close: string) =>
  Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, open_time: open, close_time: close, closed: false }));

const seasons: Season[] = [
  { id: 1, name: 'Winter', start_month: 9, start_day: 1, hours: week('17:00', '01:00') },
  { id: 2, name: 'Sommer', start_month: 6, start_day: 1, hours: week('18:00', '22:00') },
];

test('season lookup wraps around the year end', () => {
  assert.equal(seasonFor('2027-01-15', seasons)?.name, 'Winter');
  assert.equal(seasonFor('2027-07-01', seasons)?.name, 'Sommer');
  assert.equal(seasonFor('2027-09-01', seasons)?.name, 'Winter');
});

test('closing after midnight counts to the opening day', () => {
  assert.equal(openMinutesOn('2027-01-15', seasons, []), 8 * 60);
  assert.equal(openMinutesOn('2027-07-01', seasons, []), 4 * 60);
});

test('exceptions override the season', () => {
  const ex = [{ day: '2026-12-31', open_time: null, close_time: null, closed: true, note: null }];
  assert.equal(openMinutesOn('2026-12-31', seasons, ex), 0);
  assert.equal(openingOn('2026-12-31', seasons, ex), null);
  assert.deepEqual(openingOn('2027-01-15', seasons, ex), { open: '17:00', close: '01:00' });
});
