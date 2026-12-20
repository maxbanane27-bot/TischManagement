import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birthdaysCelebratedOn } from './birthday.js';

test('birthdays of a normal day', () => {
  assert.deepEqual(birthdaysCelebratedOn('2026-12-20'), ['12-20']);
});

test('29 February is celebrated on the 28th unless it is a leap year', () => {
  assert.deepEqual(birthdaysCelebratedOn('2027-02-28'), ['02-28', '02-29']);
  assert.deepEqual(birthdaysCelebratedOn('2028-02-28'), ['02-28']);
  assert.deepEqual(birthdaysCelebratedOn('2028-02-29'), ['02-29']);
  assert.deepEqual(birthdaysCelebratedOn('2100-02-28'), ['02-28', '02-29']);
});
