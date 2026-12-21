import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';

async function run() {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GOOGLE_APPLICATION_CREDENTIALS, undefined);
  const app = initializeApp({ projectId: 'demo-revlet-release' });
  const adminDb = getFirestore(app);
  const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  const secret = randomUUID();
  const reached = { provider: 0, alerts: 0 };
  const expiry = '2000-01-01T00:00:00.000Z';
  const id = randomUUID();
  const liveOrg = adminDb.doc('organizations/live-' + id);
  const expiredOrg = adminDb.doc('organizations/closed-' + id);
  const due = liveOrg.collection('mailUsers').doc('held-alias');
  const future = liveOrg.collection('mailUsers').doc('recoverable');
  const closedMailbox = expiredOrg.collection('mailUsers').doc('retained');

  mock.module(local('../src/firebase/admin.ts'), { namedExports: { adminDb } });
  mock.module(local('../src/lib/security/secret-loader.ts'), { namedExports: {
    loadRuntimeSecret: async (key: string) => ({ current: key === 'CRON_SECRET' ? secret : null }),
  } });
  mock.module(local('../src/lib/mail-app-passwords.ts'), { namedExports: { retryDeviceSyncJobs: async () => {} } });
  mock.module(local('../src/lib/mail-ephemeral-retention.ts'), { namedExports: {
    reconcileEphemeralMail: async () => ({ failedMailboxes: 0 }),
  } });
  mock.module(local('../src/lib/mail-spam-trash-retention.ts'), { namedExports: {
    reconcileSpamAndTrashMail: async () => ({ failedMailboxes: 0 }),
  } });
  mock.module(local('../src/lib/cache/upstash.ts'), { namedExports: { invalidateOrgCache: async () => {} } });
  mock.module(local('../src/lib/revlet-alerts.ts'), { namedExports: {
    resolveOrganizationOwnerEmail: async () => 'owner@alpha.test',
    sendRevletAlertEmail: async () => { reached.alerts++; throw Error('No alert delivery in fixture'); },
  } });
  // Pretend a mail provider is configured but never issue a real call.
  process.env.STALWART_BASE_URL = 'https://127.0.0.1:1';
  process.env.STALWART_ADMIN_USER = 'fixture-only';
  process.env.STALWART_ADMIN_TOKEN = randomUUID();
  mock.method(globalThis, 'fetch', async () => {
    reached.provider++;
    throw Error('Unexpected outbound HTTP in legal hold fixture');
  });
  try {
    await Promise.all([
      liveOrg.set({ domain: 'alpha.test', mailServiceActive: true, mailPlanTier: 'pro' }),
      expiredOrg.set({ domain: 'beta.test', mailServiceActive: false, mailPlanTier: 'pro', mailPurgeScheduledAt: expiry }),
      due.set({ status: 'deleted', primaryEmail: 'custodian@alpha.test', aliases: ['ev-archive@alpha.test'], recoverableUntil: expiry }),
      future.set({ status: 'deleted', primaryEmail: 'future@alpha.test',
        recoverableUntil: new Date(Date.now() + 14 * 86400000).toISOString() }),
      closedMailbox.set({ status: 'suspended', primaryEmail: 'custodian@beta.test' }),
      liveOrg.collection('mailLegalHolds').doc('active').set({ status: 'active', custodianEmails: [' EV-Archive@Alpha.Test '] }),
      expiredOrg.collection('mailLegalHolds').doc('active').set({ status: 'active', holdAllMailboxes: true }),
    ]);
    const { POST } = await import('../src/app/api/mail/v1/purge-expired/route');
    const route = 'http://127.0.0.1/api/mail/v1/purge-expired';
    const anonymous = await POST(new NextRequest(route, { method: 'POST' }));
    assert.equal(anonymous.status, 401);
    assert.equal((await liveOrg.collection('mailAuditLogs').get()).size, 0);
    const allowed = await POST(new NextRequest(route, { method: 'POST',
      headers: { authorization: 'Bearer ' + secret } }));
    assert.equal(allowed.status, 200);
    const runResult = await allowed.json();
    assert.equal(runResult.purgedOrgsCount, 0);
    assert.equal(runResult.purgedUsersCount, 0);
    assert.equal(runResult.notificationsSent, 0);
    assert.deepEqual(reached, { provider: 0, alerts: 0 });
    assert.equal((await due.get()).get('status'), 'deleted');
    assert.equal((await future.get()).get('status'), 'deleted');
    assert.equal((await closedMailbox.get()).exists, true);
    assert.equal((await expiredOrg.get()).get('mailPurgeScheduledAt'), expiry);
    assert.equal((await liveOrg.collection('mailRoutingReservations').doc('active').get()).exists, false);
    for (const [org, target] of [[liveOrg, 'custodian@alpha.test'], [expiredOrg, expiredOrg.id]] as const) {
      const events = await org.collection('mailAuditLogs').where('action', '==', 'LEGAL_HOLD_PURGE_BLOCKED').get();
      assert.equal(events.size, 1);
      assert.equal(events.docs[0].get('target'), target);
    }
    console.log('Legal-hold retention route: 401 without owner-authorized fixture secret; 200 authenticated; alias-scoped and org-wide holds preserved data, real Firestore audit entries written, no provider or notification attempts.');
  } finally {
    delete process.env.STALWART_BASE_URL;
    delete process.env.STALWART_ADMIN_USER;
    delete process.env.STALWART_ADMIN_TOKEN;
    mock.restoreAll();
    await adminDb.terminate();
    await deleteApp(app);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
