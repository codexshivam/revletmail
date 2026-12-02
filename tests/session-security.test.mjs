import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import {
  createSessionToken, createStepUpToken, verifySessionToken, verifyStepUpToken,
} from '../src/lib/session.ts';

process.env.TOKEN_ENCRYPTION_SECRET = randomBytes(32).toString('hex');
const mailbox = { userId: 'mailbox', orgId: 'tenant', email: 'user@example.test' };

test('pending sessions expire within ten minutes, including when an expiration is supplied', () => {
  const start = Date.now();
  const token = createSessionToken({ ...mailbox, mfaPending: true, exp: start + 86400000 });
  const session = verifySessionToken(token);
  assert.ok(session.exp - session.iat <= 600000);
  assert.ok(session.exp >= start + 599999);
});

test('session and remembered-device credentials have distinct purposes', () => {
  const session = createSessionToken(mailbox);
  const device = createSessionToken({ ...mailbox, purpose: 'trusted-device' });
  assert.ok(verifySessionToken(session));
  assert.ok(verifySessionToken(device, 'trusted-device'));
  assert.equal(verifySessionToken(session, 'trusted-device'), null);
  assert.equal(verifySessionToken(device), null);
});

test('step-up approval belongs to one tenant, mailbox, and session', () => {
  const session = verifySessionToken(createSessionToken(mailbox));
  const token = createStepUpToken(session, 'totp');
  assert.ok(verifyStepUpToken(token, session));
  for (const change of [{ orgId: 'other' }, { userId: 'other' }, { jti: 'other' }]) {
    assert.equal(verifyStepUpToken(token, { ...session, ...change }), false);
  }
  assert.equal(verifyStepUpToken(createStepUpToken(session, 'totp', -1), session), false);
});
