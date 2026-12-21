import assert from 'node:assert/strict';
import test from 'node:test';
import { readControlPlaneLogin } from '../src/lib/auth-login-upstream.ts';

const data = {
  ok: true,
  organization: { id: 'synthetic-tenant', enforceMfa: true },
  mailbox: { id: 'synthetic-mailbox', primaryEmail: 'test@example.test', sessionsRevokedAt: 1 },
  mfa: { enabled: true, methods: ['totp'] },
};
const json = (value, init) => Response.json(value, init);

test('accepts the known Admin contract and retains the security fields', async () => {
  const actual = await readControlPlaneLogin(async () => json(data));
  assert.deepEqual(actual, { ok: true, data: {
    organization: data.organization, mailbox: data.mailbox, mfa: data.mfa,
  } });
});

test('accepts explicitly unenrolled MFA and retains mandatory enrollment policy', async () => {
  const actual = await readControlPlaneLogin(async () => json({ ...data, mfa: { enabled: false, methods: [] } }));
  assert.equal(actual.ok, true);
  assert.equal(actual.data.organization.enforceMfa, true);
  assert.deepEqual(actual.data.mfa, { enabled: false, methods: [] });
});

test('does not expose upstream text or auto-retry a cold failure', async () => {
  let calls = 0;
  const request = async () => ++calls === 1
    ? json({ error: 'synthetic opaque provider detail' }, { status: 500 })
    : json(data);
  const first = await readControlPlaneLogin(request);
  assert.equal(calls, 1);
  assert.equal(first.status, 503);
  assert.equal(first.retryAfterSec, 10);
  assert.doesNotMatch(first.error, /opaque provider/);
  assert.equal((await readControlPlaneLogin(request)).ok, true);
  assert.equal(calls, 2);
});

test('makes transport rejection and timeout explicitly retryable', async () => {
  for (const error of [new TypeError('network detail'), new DOMException('timeout detail', 'TimeoutError')]) {
    const actual = await readControlPlaneLogin(async () => { throw error; });
    assert.equal(actual.ok, false);
    assert.equal(actual.status, 503);
    assert.doesNotMatch(actual.error, /detail/);
  }
});

test('retains explicit authentication rejection and safe rate-limit timing', async () => {
  for (const status of [400, 401, 403]) {
    const actual = await readControlPlaneLogin(async () => json({ error: 'ignored private error' }, { status }));
    assert.equal(actual.status, status);
    assert.doesNotMatch(actual.error, /ignored private/);
  }
  for (const [value, expected] of [['48', 48], ['-5', 1], ['NaN', 1], ['0', 1]]) {
    const actual = await readControlPlaneLogin(async () =>
      new Response(null, { status: 429, headers: { 'Retry-After': value } }));
    assert.equal(actual.status, 429);
    assert.equal(actual.retryAfterSec, expected);
  }
});

test('cannot treat incomplete, inconsistent, or non-JSON success as a sign-in', async () => {
  for (const response of [
    new Response('<html>starting</html>'),
    json({ ...data, mfa: undefined }),
    json({ ...data, mfa: { enabled: false, methods: ['totp'] } }),
    json({ ...data, organization: { id: 'synthetic-tenant' } }),
    json({ ...data, mailbox: { ...data.mailbox, sessionsRevokedAt: 'unknown' } }),
    json({ ...data, mailbox: { ...data.mailbox, primaryEmail: '' } }),
    new Response(null, { status: 204 }),
    new Response(null, { status: 404 }),
  ]) {
    const actual = await readControlPlaneLogin(async () => response);
    assert.equal(actual.ok, false);
    assert.equal(actual.status, 503);
  }
});
