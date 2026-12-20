import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingOn, openMinutesOn, seasonFor, Season } from './opening.js';

const week = (open: string, close: string) =>
  Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, open_time: open, close_time: close, closed: false }));

const seasons: Season[] = [
  { id: 1, name: 'Winter', starts_on: '2026-09-01', hours: week('17:00', '01:00') },
  { id: 2, name: 'Sommer', starts_on: '2026-06-01', hours: week('18:00', '22:00') },
];

test('season lookup wraps around the year end', () => {
  assert.equal(seasonFor('2027-01-15', seasons)?.name, 'Winter');
  assert.equal(seasonFor('2027-07-01', seasons)?.name, 'Sommer');
  assert.equal(seasonFor('2027-09-01', seasons)?.name, 'Winter');
});

test('each year can have its own plan', () => {
  const all = [
    ...seasons,
    { id: 3, name: 'Frühling 28', starts_on: '2028-04-18', hours: week('18:00', '00:00') },
    { id: 4, name: 'Herbst 28', starts_on: '2028-09-04', hours: week('17:00', '00:00') },
  ];
  assert.equal(seasonFor('2027-09-01', all)?.name, 'Winter'); // no plan of its own: as in 2026
  assert.equal(seasonFor('2028-04-17', all)?.name, 'Winter'); // last season of the year before runs on
  assert.equal(seasonFor('2028-04-18', all)?.name, 'Frühling 28');
  assert.equal(seasonFor('2028-06-01', all)?.name, 'Frühling 28'); // the 2026 summer no longer applies
  assert.equal(seasonFor('2029-01-15', all)?.name, 'Herbst 28');
  assert.equal(seasonFor('2029-04-18', all)?.name, 'Frühling 28');
  assert.equal(seasonFor('2024-07-01', all)?.name, 'Sommer'); // before the first plan
  assert.equal(seasonFor('2024-01-15', all)?.name, 'Winter');
  assert.equal(seasonFor('2028-01-15', []), undefined);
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
