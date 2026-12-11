import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { PATCH } from '../src/app/api/mail/emails/route';
import { requireLiveMailSession } from '../src/lib/live-mail-session';
import { verifyLiveSenderAuthorization } from '../src/lib/mail-submission';
import { createSessionToken, SESSION_COOKIE_NAME, verifySessionToken } from '../src/lib/session';

const owner = 'user@primary.test';
const userAlias = 'person@secondary.test';
const sharedPrimary = 'support@primary.test';
const sharedAlias = 'help@secondary.test';
const domains = ['primary.test', 'secondary.test'];

function setup(t: import('node:test').TestContext) {
  const fixture = {
    TOKEN_ENCRYPTION_SECRET: randomBytes(32).toString('hex'),
    REVLET_MAIL_INTERNAL_SECRET: 'test-control-plane',
    REVLET_CONTROL_PLANE_URL: 'https://control.example.test',
    STALWART_BASE_URL: 'https://stalwart.example.test',
    STALWART_ADMIN_USER: 'test-admin',
    STALWART_ADMIN_TOKEN: 'test-stalwart',
  };
  for (const [key, value] of Object.entries(fixture)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
}

function liveMailbox(accessLevel: string) {
  return {
    ok: true, active: true,
    organization: { id: 'workspace', accountDomains: domains },
    mailbox: {
      id: 'user', primaryEmail: owner, role: 'MEMBER', aliases: [userAlias], stalwartAccountId: 'account',
      sharedMailboxes: [{ id: 'shared', displayName: 'Support', email: sharedPrimary, aliases: [sharedAlias], accessLevel }],
      sharedMailboxAddresses: [sharedPrimary, sharedAlias],
    },
  };
}

test('live Send As checks the exact address and the delegate grant', async t => {
  setup(t);
  let access = 'FULL_ACCESS';
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    assert.equal(url.pathname, '/api/mail/v1/session');
    assert.equal(url.searchParams.get('orgId'), 'workspace');
    assert.equal(url.searchParams.get('userId'), 'user');
    return Response.json(liveMailbox(access));
  });
  const verify = (requestedFromEmail: string) => verifyLiveSenderAuthorization({
    orgId: 'workspace', userId: 'user', ownerEmail: owner, requestedFromEmail,
  });
  for (const address of [owner, userAlias, sharedAlias.toUpperCase()]) {
    assert.equal((await verify(address)).status, 200);
  }
  access = 'SEND_AS';
  assert.equal((await verify(sharedAlias)).status, 200);
  access = 'READ_ONLY';
  assert.equal((await verify(sharedAlias)).status, 403);
  assert.equal((await verify('unassigned@secondary.test')).status, 403);
});

test('shared alias message changes require a fresh Full Access grant', async t => {
  setup(t);
  let access = 'FULL_ACCESS';
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === '/api/mail/v1/session') return Response.json(liveMailbox(access));
    const [[method, params, tag]] = JSON.parse(String(init?.body)).methodCalls;
    if (method === 'x:Account/get') {
      assert.deepEqual(params.ids, ['account']);
      return Response.json({ methodResponses: [[method, { list: [{ id: 'account', emailAddress: owner }] }, tag]] });
    }
    assert.equal(params.accountId, 'account');
    if (method === 'Email/get') {
      return Response.json({ methodResponses: [[method, {
        accountId: 'account', list: [{ id: 'message', 'header:X-Original-To:asText:all': [`Support <${sharedAlias}>`] }],
      }, tag]] });
    }
    assert.equal(method, 'Email/set');
    writes++;
    return Response.json({ methodResponses: [[method, { accountId: 'account', updated: { message: null } }, tag]] });
  });
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true });
  const mutate = () => PATCH(new NextRequest('https://mail.example.test/api/mail/emails', {
    method: 'PATCH', headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    body: JSON.stringify({ emailId: 'message', action: 'read' }),
  }));
  assert.equal((await mutate()).status, 200);
  for (const revokedAccess of ['READ_ONLY', 'SEND_AS']) {
    access = revokedAccess;
    assert.equal((await mutate()).status, 403);
  }
  assert.equal(writes, 1);
});

test('account domains stay out of cookies and inactive mailbox responses carry the session end reason', async t => {
  setup(t);
  let inactive: string | null = null;
  t.mock.method(globalThis, 'fetch', async () => inactive
    ? Response.json({ ok: false, active: false, status: inactive }, { status: 403 })
    : Response.json(liveMailbox('FULL_ACCESS')));
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true, accountDomains: domains });
  assert.equal(verifySessionToken(token)?.accountDomains, undefined);
  const req = new NextRequest('https://mail.example.test/api/mail/emails', { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } });
  const active = await requireLiveMailSession(req);
  assert.ok(active.ok);
  assert.deepEqual(active.session.accountDomains, domains);
  assert.deepEqual(active.session.sharedMailboxes?.[0].aliases, [sharedAlias]);
  for (inactive of ['paused', 'suspended', 'inactive_domain']) {
    const result = await requireLiveMailSession(req);
    assert.ok(!result.ok);
    assert.equal(result.response.status, 401);
    assert.equal((await result.response.json()).reason, inactive);
    assert.match(result.response.headers.get('set-cookie') ?? '', /Expires=/i);
  }
});

test('organization-enforced MFA accepts only sessions with a signed factor claim', async t => {
  setup(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ...liveMailbox('FULL_ACCESS'),
    organization: { id: 'workspace', enforceMfa: true },
  }));
  for (const factorVerified of [false, true]) {
    const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true, factorVerified });
    assert.equal(verifySessionToken(token)?.factorVerified, factorVerified);
    const request = new NextRequest('https://mail.example.test/api/mail/emails', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const result = await requireLiveMailSession(request);
    assert.equal(result.ok, factorVerified);
  }
});

test('conflicting shared aliases do not grant Send As access', async t => {
  setup(t);
  const data = liveMailbox('FULL_ACCESS');
  data.mailbox.sharedMailboxes.push({
    id: 'other', displayName: 'Other inbox', email: 'other@primary.test',
    aliases: [sharedAlias], accessLevel: 'READ_ONLY',
  });
  t.mock.method(globalThis, 'fetch', async () => Response.json(data));
  const request = { orgId: 'workspace', userId: 'user', ownerEmail: owner };
  assert.equal((await verifyLiveSenderAuthorization({ ...request, requestedFromEmail: sharedAlias })).status, 403);
  assert.equal((await verifyLiveSenderAuthorization({ ...request, requestedFromEmail: sharedPrimary })).status, 200);
});

test('draft deletion stops if the provider returns a different account or message', async t => {
  setup(t);
  const { DELETE } = await import('../src/app/api/mail/drafts/route');
  let providerAccount = 'different';
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init?: RequestInit) => {
    if (new URL(input).pathname === '/api/mail/v1/session') return Response.json(liveMailbox('FULL_ACCESS'));
    const [[method, , tag]] = JSON.parse(String(init?.body)).methodCalls;
    if (method === 'x:Account/get') return Response.json({ methodResponses: [[method, {
      list: [{ id: 'account', emailAddress: owner }],
    }, tag]] });
    if (method === 'Email/get') return Response.json({ methodResponses: [[method, {
      accountId: providerAccount, state: 'verified-state', list: [{ id: 'unrequested-draft', keywords: { $draft: true } }],
    }, tag]] });
    writes++;
    throw new Error('Unexpected provider mutation.');
  });
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true });
  const discard = () => DELETE(new NextRequest('https://mail.example.test/api/mail/drafts', {
    method: 'DELETE',
    headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    body: JSON.stringify({ draftId: 'requested-draft' }),
  }));
  assert.equal((await discard()).status, 502);
  providerAccount = 'account';
  assert.equal((await discard()).status, 404);
  assert.equal(writes, 0);
});

test('middleware preserves paused mailbox reasons before a mail route runs', async t => {
  setup(t);
  const { middleware } = await import('../src/middleware');
  t.mock.method(globalThis, 'fetch', async () => Response.json({ active: false, enforceMfa: false, reason: 'paused' }));
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true });
  const result = await middleware(new NextRequest('https://mail.example.test/mail/inbox', {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
  }));
  assert.equal(result.status, 307);
  const login = new URL(result.headers.get('location')!);
  assert.equal(login.pathname, '/login');
  assert.equal(login.searchParams.get('sessionEnded'), 'paused');
  assert.match(result.headers.get('set-cookie') ?? '', /Max-Age=0/);
});

test('MFA enrollment secrets are issued for one sign-in and rejected in another', async t => {
  setup(t);
  const { POST } = await import('../src/app/api/auth/mfa/route');
  let record: Record<string, unknown> = { version: 0 };
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init?: RequestInit) => {
    const pathname = new URL(input).pathname;
    if (pathname.endsWith('/security-state')) return Response.json({ allowed: true, windowEnd: Date.now() + 60_000 });
    assert.equal(pathname, '/api/mail/v1/mfa');
    if (init?.method === 'PUT') {
      const request = JSON.parse(String(init.body));
      record = { ...request.record, version: request.version + 1 };
      writes += 1;
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, enforceMfa: true, record });
  });
  const post = (jti: string, body: object) => POST(new NextRequest('https://mail.example.test/api/auth/mfa', {
    method: 'POST',
    headers: { cookie: SESSION_COOKIE_NAME + '=' + createSessionToken({
      userId: 'user', orgId: 'workspace', email: owner, jti, mfaPending: true, mfaVerified: false,
    }) },
    body: JSON.stringify(body),
  }));
  const issued = await post('first-sign-in', { action: 'totp_setup' });
  assert.equal(issued.status, 200);
  const enrollment = record.totpEnrollment as { sessionId: string; expiresAt: number };
  assert.equal(enrollment.sessionId, 'first-sign-in');
  assert.ok(enrollment.expiresAt > Date.now());
  const assertion = await post('second-sign-in', { action: 'totp_enable', code: '123456' });
  assert.equal(assertion.status, 400);
  assert.equal(writes, 1);
});

test('snippet caches distinguish the same mailbox ID in different workspaces', async () => {
  const { snippetCacheKey } = await import('../src/lib/mail-cache-db');
  assert.notEqual(snippetCacheKey({ orgId: 'workspace-a', userId: 'shared-id' }),
    snippetCacheKey({ orgId: 'workspace-b', userId: 'shared-id' }));
  assert.equal(snippetCacheKey(null), null);
});

test('outbound recipient validation rejects malformed input and deduplicates the whole envelope', async () => {
  const { normalizeOutboundRecipients } = await import('../src/lib/mail-submission');
  assert.deepEqual(
    normalizeOutboundRecipients(['Person <A@example.com>'], ['a@example.com', 'b@example.com'], ['B@example.com']),
    { lists: [['a@example.com'], ['b@example.com'], []], all: ['a@example.com', 'b@example.com'] },
  );
  assert.equal(normalizeOutboundRecipients(['a@example.com', 'broken'], [], []), null);
  assert.equal(normalizeOutboundRecipients([], ['a@example.com\r\n'], []), null);
  assert.equal(normalizeOutboundRecipients('a@example.com', [], []), null);
});

test('an incomplete Stalwart submission response remains uncertain and keeps its dispatch claim', async t => {
  setup(t);
  const { submitOutboundMail } = await import('../src/lib/mail-submission');
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname === '/api/mail/v1/session') return Response.json(liveMailbox('FULL_ACCESS'));
    const body = JSON.parse(String(init?.body));
    if (pathname === '/api/mail/v1/outbound-policy') {
      return Response.json({ allowed: true, bodyText: 'Body', bodyHtml: '<p>Body</p>' });
    }
    if (pathname === '/api/mail/v1/quota') {
      actions.push(body.action || body.submissionStatus || 'reserve');
      return Response.json({ ok: true });
    }
    const [[method, , tag]] = body.methodCalls;
    if (method === 'x:Account/get') {
      return Response.json({ methodResponses: [[method, { list: [{ id: 'account', emailAddress: owner }] }, tag]] });
    }
    if (method === 'Mailbox/get') {
      return Response.json({ methodResponses: [
        ['Mailbox/get', { list: [{ id: 'sent', role: 'sent' }] }, 'mb'],
        ['Identity/get', { list: [{ id: 'owner-identity', email: owner }] }, 'id'],
      ] });
    }
    assert.equal(method, 'Email/set');
    assert.equal(tag, 'c1');
    return Response.json({ methodResponses: [] });
  });
  const result = await submitOutboundMail({
    orgId: 'workspace', actorUid: 'user', ownerEmail: owner, accountId: 'account',
    fromEmail: owner, to: ['recipient@example.test'], subject: 'Subject', bodyText: 'Body',
    submissionId: 'unknown-result',
  });
  assert.equal(result.status, 409);
  assert.equal(result.retryable, true);
  assert.deepEqual(actions, ['reserve', 'beginDispatch']);
});

test('mailbox resolution accepts only a unique primary account', async () => {
  const { matchStalwartAccountByEmail } = await import('../src/lib/mail-server-client');
  const alias = { id: 'other', emailAddress: 'other@primary.test', emails: [owner] };
  const primary = { id: 'principal', name: 'user', domainId: 'primary' };
  const domainList = [{ id: 'primary', name: 'primary.test' }];
  assert.equal(matchStalwartAccountByEmail([alias], domainList, owner), undefined);
  assert.equal(matchStalwartAccountByEmail([alias, primary], domainList, owner), primary);
  assert.equal(matchStalwartAccountByEmail([primary, { id: 'duplicate', emailAddress: owner }], domainList, owner), undefined);
});

test('the Stalwart client retries malformed read responses but never replays a write', async t => {
  setup(t);
  const { callStalwartJmap } = await import('../src/lib/mail-server-client');
  let callCount = 0;
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    if (++callCount === 2) {
      return Response.json({ methodResponses: [['Email/get', { list: [] }, 'r']] });
    }
    return Response.json({ methodResponses: [null] });
  });
  await callStalwartJmap([['Email/get', { accountId: 'account' }, 'r']]);
  assert.equal(fetch.mock.callCount(), 2);
  await assert.rejects(callStalwartJmap([['Email/set', { accountId: 'account' }, 'w']]), /Invalid Stalwart/);
  assert.equal(fetch.mock.callCount(), 3);
});

test('an attachment upload is confirmed only for the requested Stalwart account', async t => {
  setup(t);
  const { POST } = await import('../src/app/api/mail/attachments/route');
  let uploadAccount = 'different-account';
  t.mock.method(globalThis, 'fetch', async (input: URL | string, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname === '/api/mail/v1/session') return Response.json(liveMailbox('FULL_ACCESS'));
    if (pathname === '/.well-known/jmap') return Response.json({ uploadUrl: '/jmap/upload/{accountId}/' });
    if (pathname === '/jmap/upload/account/') {
      const body = await new Response(init?.body).text();
      assert.equal(body, 'hello');
      return Response.json({ accountId: uploadAccount, blobId: 'attachment-blob', size: body.length });
    }
    const [[method, , tag]] = JSON.parse(String(init?.body)).methodCalls;
    assert.equal(method, 'x:Account/get');
    return Response.json({ methodResponses: [[method, { list: [{ id: 'account', emailAddress: owner }] }, tag]] });
  });
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true });
  const upload = () => POST(new NextRequest('https://mail.example.test/api/mail/attachments', {
    method: 'POST',
    headers: {
      cookie: `${SESSION_COOKIE_NAME}=${token}`,
      'content-type': 'text/plain',
      'x-revlet-file-name': 'test.txt',
      'x-revlet-file-size': '5',
    },
    body: 'hello',
  }));
  assert.equal((await upload()).status, 502);
  uploadAccount = 'account';
  const response = await upload();
  assert.equal(response.status, 200);
  assert.ok((await response.json()).attachment.verificationToken);
});

test('a Revlet session revocation reaches both RevletMail profile and API requests', async t => {
  setup(t);
  const { GET } = await import('../src/app/api/auth/me/route');
  let revoked = false;
  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const url = new URL(input);
    if (url.pathname === '/api/mail/v1/security-state') return Response.json({ allowed: true });
    assert.equal(url.pathname, '/api/mail/v1/session');
    assert.equal(url.searchParams.get('jti'), 'revoked-session-fixture');
    return revoked ? Response.json({ active: false, status: 'revoked' }, { status: 403 })
      : Response.json(liveMailbox('FULL_ACCESS'));
  });
  const token = createSessionToken({
    userId: 'user', orgId: 'workspace', email: owner, jti: 'revoked-session-fixture', mfaVerified: true,
  });
  const request = new NextRequest('https://mail.example.test/api/auth/me', {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
  });
  assert.equal((await requireLiveMailSession(request)).ok, true);
  revoked = true;
  const api = await requireLiveMailSession(request);
  assert.equal(api.ok, false);
  if (!api.ok) assert.equal(api.response.status, 401);
  const profile = await GET(request);
  assert.equal(profile.status, 401);
  assert.equal((await profile.json()).reason, 'revoked');
});

test('a malformed Revlet success cannot log out a valid webmail session', async t => {
  setup(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, active: true }));
  const token = createSessionToken({ userId: 'user', orgId: 'workspace', email: owner, mfaVerified: true });
  const outcome = await requireLiveMailSession(new NextRequest('https://mail.example.test/api/mail/settings', {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
  }));
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.response.status, 503);
    assert.equal(outcome.response.headers.get('set-cookie'), null);
  }
});
