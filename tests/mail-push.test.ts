import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { parsePreferences, pushContent, verifyDeliverySignature, type DeliveryEvent } from '../src/lib/mail-push';

const event: DeliveryEvent = { orgId: 'org', userId: 'user', emailId: 'email', threadId: 'thread',
  senderName: 'Alice', subject: 'Invoice', preview: 'Private details' };

test('push content hides unapproved fields', () => {
  const prefs = parsePreferences({ enabled: true });
  assert.deepEqual(pushContent(event, prefs), { title: 'Revlet Mail', body: 'New email received' });
  assert.deepEqual(pushContent(event, { enabled: true, sender: true, subject: true, preview: false, importantOnly: false, sound: true }),
    { title: 'Alice', body: 'Invoice' });
  assert.deepEqual(pushContent(event, { enabled: true, sender: false, subject: false, preview: true, importantOnly: false, sound: true }),
    { title: 'Revlet Mail', body: 'Private details' });
});

test('delivery signatures bind the body and expire', () => {
  const now = 1700000000000;
  const timestamp = String(now);
  const body = JSON.stringify(event);
  const sig = createHmac('sha256', 'test-secret').update(`${timestamp}.${body}`).digest('hex');
  assert.equal(verifyDeliverySignature(body, timestamp, sig, 'test-secret', now), true);
  assert.equal(verifyDeliverySignature(body + ' ', timestamp, sig, 'test-secret', now), false);
  assert.equal(verifyDeliverySignature(body, timestamp, sig, 'test-secret', now + 300001), false);
  assert.equal(verifyDeliverySignature(body, timestamp, sig, '', now), false);
});

test('notification preferences default to audible and all mail', () => {
  assert.equal(parsePreferences({}).sound, true);
  assert.equal(parsePreferences({ sound: false, importantOnly: true }).importantOnly, true);
  assert.equal(parsePreferences({ sound: false }).sound, false);
});
