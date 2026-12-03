import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { POST, DELETE } from '../src/app/api/auth/app-passwords/route';
import { createSessionToken, SESSION_COOKIE_NAME } from '../src/lib/session';

test('a verified webmail session still needs step-up to issue and revoke device passwords', async () => {
  process.env.TOKEN_ENCRYPTION_SECRET = randomBytes(32).toString('hex');
  const token = createSessionToken({ userId: 'user', orgId: 'org', email: 'user@example.test', mfaVerified: true } as Parameters<typeof createSessionToken>[0]);
  for (const [method, handle] of [['POST',POST],['DELETE',DELETE]] as const) {
    const req = new NextRequest('https://mail.example.test/api/auth/app-passwords', { method, headers: { cookie: SESSION_COOKIE_NAME + '=' + token } });
    const res = await handle(req);
    assert.equal(res.status,403);
    assert.equal((await res.json()).code,'MFA_STEP_UP_REQUIRED');
  }
});

test('Thunderbird discovery rejects malformed addresses and DNS labels', async () => {
  const { GET } = await import('../src/app/.well-known/autoconfig/mail/config-v1.1.xml/route');
  for (const email of ['a@b@c', 'user@...', 'user@bad-.example', 'user@.']) {
    assert.equal(GET(new Request('https://mail.example.test/?emailaddress=' + encodeURIComponent(email))).status,400);
  }
  assert.equal(GET(new Request('https://mail.example.test/?emailaddress=me@example.test')).status,200);
});

test('Apple Mail profile identifiers are stable per mailbox and distinct across accounts', async () => {
  const { GET } = await import('../src/app/api/auth/client-profile/route');
  const profile = async (userId: string) => {
    const token = createSessionToken({ userId, orgId: 'org', email: userId + '@example.test', mfaVerified: true } as Parameters<typeof createSessionToken>[0]);
    const res = GET(new NextRequest('https://mail.example.test', { headers: { cookie: SESSION_COOKIE_NAME + '=' + token } }));
    assert.equal(res.headers.get('X-Content-Type-Options'),'nosniff');
    const xml = await res.text();
    assert.match(xml,/<!DOCTYPE plist/);
    return [...xml.matchAll(/<key>PayloadIdentifier<\/key><string>([^<]+)/g)].map(m => m[1]);
  };
  const first = await profile('alice');
  assert.equal(first.length,2);
  assert.deepEqual(first,await profile('alice'));
  assert.notDeepEqual(first,await profile('bob'));
});
