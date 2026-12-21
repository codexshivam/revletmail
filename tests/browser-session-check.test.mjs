import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBrowserMailSession, getMailSessionView } from '../src/lib/browser-session-check.ts';

const account = { orgId: 'org-a', userId: 'user-a', email: 'owner@example.test' };
const sample = (status, data) => async (url, options) => {
  assert.equal(url, '/api/auth/me');
  assert.equal(options.cache, 'no-store');
  return Response.json(data, { status });
};
const viewFor = (result, session = false) => getMailSessionView({
  loading: false,
  hasUser: session || result.kind === 'verified',
  userMfaPending: false,
  unavailable: result.kind === 'unavailable',
  mfaRequired: result.kind === 'mfa-required',
});

test('transient signed-in check stays on the inbox path and recovers on retry', async () => {
  for (const status of [429, 500, 503]) {
    const failed = await checkBrowserMailSession(sample(status, { ok: false, user: null }));
    assert.equal(viewFor(failed), 'retry');
    assert.equal(viewFor(failed, true), 'mailbox');
    const success = await checkBrowserMailSession(sample(200, { ok: true, user: account }));
    assert.deepEqual(success, { kind: 'verified', user: account });
    assert.equal(viewFor(success), 'mailbox');
  }
});

test('connection failure and malformed success stay on retry without rendering mail', async () => {
  const failed = await checkBrowserMailSession(async () => { throw new TypeError('offline'); });
  assert.equal(viewFor(failed), 'retry');
  const missing = await checkBrowserMailSession(sample(200, { ok: true, user: {} }));
  assert.equal(viewFor(missing), 'retry');
});

test('revocation and MFA pending remain gate decisions, separate from outage', async () => {
  const rejected = await checkBrowserMailSession(sample(401, { ok: false }));
  assert.equal(viewFor(rejected), 'login');
  const denied = await checkBrowserMailSession(sample(403, { ok: false }));
  assert.equal(viewFor(denied), 'login');
  const mfa = await checkBrowserMailSession(sample(403, { ok: false, mfaPending: true }));
  assert.equal(viewFor(mfa), 'mfa');
  const stale = await checkBrowserMailSession(sample(200, { ok: true, user: { ...account, mfaPending: true } }));
  assert.equal(viewFor(stale), 'mfa');
});
