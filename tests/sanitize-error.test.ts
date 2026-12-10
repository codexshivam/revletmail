import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeUserError } from '../src/lib/sanitize-error';

test('sanitizeUserError redacts internal infrastructure terms', () => {
  const fallback = 'Something went wrong. Please try again.';
  assert.equal(sanitizeUserError(new Error('Stalwart JMAP HTTP 502'), fallback), fallback);
  assert.equal(sanitizeUserError(new Error('Firestore permission denied'), fallback), fallback);
  assert.equal(sanitizeUserError('ECONNREFUSED 127.0.0.1:443', fallback), fallback);
  assert.equal(sanitizeUserError(new Error('Bearer token expired'), fallback), fallback);
});

test('sanitizeUserError preserves safe short user-facing messages', () => {
  const fallback = 'Fallback';
  assert.equal(sanitizeUserError(new Error('Invalid verification code.'), fallback), 'Invalid verification code.');
  assert.equal(sanitizeUserError('x'.repeat(200), fallback), fallback);
});
