import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/cron/dispatch-scheduled/route';

test('scheduled dispatch requires a valid queue and acknowledgment of job transitions', async t => {
  const settings = {
    REVLET_MAIL_INTERNAL_SECRET: 'dispatch-fixture',
    STALWART_ADMIN_USER: 'fixture-user',
    STALWART_ADMIN_TOKEN: 'fixture-password',
  };
  for (const [key, value] of Object.entries(settings)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }

  const job = {
    id: 'job', claimId: 'claim', orgId: 'workspace', actorUid: 'user',
    ownerEmail: 'owner@example.test', to: [] as string[],
  };
  let due: object = { ok: true };
  let acknowledge = false;
  let transitions = 0;
  let expected = "failed";
  let senderAvailable = true;
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = new URL(String(url));
    if (endpoint.pathname.endsWith('/snoozed')) return Response.json({ ok: true, jobs: [] });
    if (endpoint.searchParams.get('mode') === 'due') return Response.json(due);
    if (endpoint.pathname.endsWith('/session')) return senderAvailable ? Response.json({
      ok: true, active: true, organization: { id: job.orgId },
      mailbox: { id: job.actorUid, primaryEmail: job.ownerEmail, stalwartAccountId: 'mailbox' },
    }) : new Response(null, { status: 503 });
    if (endpoint.pathname.endsWith('/outbound-policy')) {
      return Response.json({ allowed: true, bodyText: '', bodyHtml: '' });
    }
    if (endpoint.pathname === '/jmap/') {
      const { methodCalls } = JSON.parse(String(init?.body));
      const lists = {
        'x:Account/get': [{ id: 'mailbox', emailAddress: job.ownerEmail }],
        'Mailbox/get': [{ id: 'sent', role: 'sent' }],
        'Identity/get': [{ id: 'identity', email: job.ownerEmail }],
      };
      return Response.json({ methodResponses: methodCalls.map(([name, , tag]: [keyof typeof lists, unknown, string]) => {
        assert.ok(lists[name], 'A replay must not submit to Stalwart a second time');
        return [name, { list: lists[name] }, tag];
      }) });
    }
    if (endpoint.pathname.endsWith('/quota')) {
      assert.equal(JSON.parse(String(init?.body)).submissionId, job.id);
      return Response.json({
        ok: true, idempotentReplay: true,
        submissionRecord: { submissionStatus: 'submitted', deliveryState: 'queued' },
      });
    }
    assert.equal(init?.method, 'PATCH');
    const body = JSON.parse(String(init.body));
    assert.equal(body.id, job.id);
    assert.equal(body.claimId, job.claimId);
    assert.equal(body.status, expected);
    transitions++;
    return Response.json(acknowledge ? { ok: true } : {});
  });
  const dispatch = () => POST(new NextRequest('https://mail.example.test/api/cron/dispatch-scheduled', {
    method: 'POST', headers: { Authorization: 'Bearer dispatch-fixture' },
  }));
  assert.equal((await dispatch()).status, 502);
  assert.equal(transitions, 0);
  due = { ok: true, jobs: [job] };
  assert.equal((await dispatch()).status, 502);
  assert.equal(transitions, 1);
  acknowledge = true;
  const result = await dispatch();
  assert.equal(result.status, 200);
  assert.equal((await result.json()).failedCount, 1);
  assert.equal(transitions, 2);

  job.to.push('recipient@example.test');
  expected = 'scheduled';
  senderAvailable = false;
  const retry = await dispatch();
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).retriedCount, 1);

  expected = 'sent';
  senderAvailable = true;
  const accepted = await dispatch();
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).sentCount, 1);
  assert.equal(transitions, 4);
});
