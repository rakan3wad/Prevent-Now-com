/**
 * Run with:  npm test
 *
 * The dashboard holds personal health data, so an unset or empty password
 * must never open it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { passwordMatches } from './password.ts';

test('the right password matches', () => {
  assert.equal(passwordMatches('a', 'a'), true);
});

test('a wrong password does not match', () => {
  assert.equal(passwordMatches('a', 'b'), false);
});

test('an empty configured password never matches, even when given empty', () => {
  assert.equal(passwordMatches('', ''), false);
});

test('an unset configured password never matches', () => {
  assert.equal(passwordMatches('a', undefined), false);
});

test('a non-string password never matches', () => {
  assert.equal(passwordMatches(42, '42'), false);
});
