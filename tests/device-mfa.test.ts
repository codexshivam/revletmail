import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { POST, DELETE } from '../src/app/api/auth/app-passwords/route';
import { createSessionToken, SESSION_COOKIE_NAME } from '../src/lib/session';
import { GET as listEmails } from '../src/app/api/mail/emails/route';
import { POST as saveDraft } from '../src/app/api/mail/drafts/route';
import { getMailboxMessageBlob } from '../src/lib/mail-server-client';

test('blob ownership requires a message and matching attachment in the requested mailbox', async (t) => {
  process.env.STALWART_BASE_URL = 'https://mail.example.test';
  process.env.STALWART_ADMIN_USER = 'fixture';
  process.env.STALWART_ADMIN_TOKEN = 'fixture';
  let providerAccount = 'account';
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const payload = JSON.parse(init.body as string);
    assert.equal(payload.methodCalls[0][1].accountId, 'account');
    return Response.json({ methodResponses: [['Email/get', {
      accountId: providerAccount,
      list: [{ id: 'message', blobId: 'raw', size: 80, attachments: [
        { blobId: 'part', size: 20, type: 'image/png' },
      ] }],
    }, 'blobOwner']] });
  });
  assert.equal((await getMailboxMessageBlob('account', 'message', 'raw', 'message'))?.size, 80);
  assert.equal((await getMailboxMessageBlob('account', 'message', 'part', 'attachment'))?.size, 20);
  assert.equal(await getMailboxMessageBlob('account', 'message', 'other', 'attachment'), null);
  assert.equal(await getMailboxMessageBlob('account', 'different', 'part', 'attachment'), null);
  assert.equal(await getMailboxMessageBlob('account', 'message', 'raw', 'attachment'), null);
  providerAccount = 'other';
  await assert.rejects(getMailboxMessageBlob('account', 'message', 'part', 'attachment'), /ownership/);
});

test('a signed cookie for an inactive mailbox cannot list messages or write drafts', async (t) => {
  process.env.TOKEN_ENCRYPTION_SECRET = randomBytes(32).toString('hex');
  process.env.REVLET_MAIL_INTERNAL_SECRET = 'fixture-internal';
  const token = createSessionToken({ userId: 'user', orgId: 'org', email: 'user@example.test', mfaVerified: true } as Parameters<typeof createSessionToken>[0]);
  const fetch = t.mock.method(globalThis, 'fetch', async (input: URL) => {
    assert.equal(input.pathname, '/api/mail/v1/session');
    return Response.json({ ok: false, active: false }, { status: 403 });
  });
  for (const [method, handler] of [['GET', listEmails], ['POST', saveDraft]] as const) {
    const response = await handler(new NextRequest('https://mail.example.test', {
      method, headers: { cookie: SESSION_COOKIE_NAME + '=' + token },
    }));
    assert.equal(response.status, 401);
  }
  assert.equal(fetch.mock.callCount(), 2);
});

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

test('Apple Mail profile identifiers are stable per mailbox and distinct across accounts', async (t) => {
  process.env.TOKEN_ENCRYPTION_SECRET = randomBytes(32).toString('hex');
  process.env.REVLET_MAIL_INTERNAL_SECRET = 'fixture-internal';
  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const u = typeof input === 'string' ? new URL(input) : input;
    assert.equal(u.pathname, '/api/mail/v1/session');
    const userId = u.searchParams.get('userId') || 'alice';
    return Response.json({
      ok: true,
      active: true,
      organization: { id: 'org', enforceMfa: false },
      mailbox: { id: userId, primaryEmail: userId + '@example.test', role: 'MEMBER', sessionsRevokedAt: 0 },
    });
  });
  const { GET } = await import('../src/app/api/auth/client-profile/route');
  const profile = async (userId: string) => {
    const token = createSessionToken({ userId, orgId: 'org', email: userId + '@example.test', mfaVerified: true } as Parameters<typeof createSessionToken>[0]);
    const res = await GET(new NextRequest('https://mail.example.test', { headers: { cookie: SESSION_COOKIE_NAME + '=' + token } }));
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
