import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  buildFcmMessage,
  parsePreferences,
  pushContent,
  verifyDeliverySignature,
  type DeliveryEvent,
  type PushDevice,
} from '../src/lib/mail-push';

const event: DeliveryEvent = { orgId: 'org', userId: 'user', emailId: 'email', threadId: 'thread',
  senderName: 'Alice', senderEmail: 'alice@example.com', subject: 'Invoice', preview: 'Private details' };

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

test('FCM payload uses high priority for new mail and normal/background for state updates', () => {
  const androidDevice: PushDevice = {
    token: 'fcm-token-android-1234567890',
    platform: 'android',
    preferences: { enabled: true, sender: true, subject: true, preview: true, importantOnly: false, sound: true },
  };
  const iosDevice: PushDevice = { ...androidDevice, token: 'fcm-token-ios-1234567890', platform: 'ios' };

  const androidMail = buildFcmMessage(event, androidDevice, 3);
  assert.ok('android' in androidMail);
  assert.equal(androidMail.android.priority, 'high');
  assert.equal(androidMail.android.direct_boot_ok, true);
  assert.equal(androidMail.data.senderEmail, 'alice@example.com');

  const androidState = buildFcmMessage({ ...event, kind: 'state' }, androidDevice, 2);
  assert.ok('android' in androidState);
  assert.equal(androidState.android.priority, 'normal');
  assert.ok(androidState.android.collapse_key?.startsWith('state_'));

  const iosMail = buildFcmMessage(event, iosDevice, 3);
  assert.ok('apns' in iosMail);
  assert.equal(iosMail.apns.headers['apns-push-type'], 'alert');
  assert.equal(iosMail.apns.headers['apns-priority'], '10');
  assert.ok('interruption-level' in iosMail.apns.payload.aps);
  assert.equal(iosMail.apns.payload.aps['interruption-level'], 'active');

  const iosState = buildFcmMessage({ ...event, kind: 'state' }, iosDevice, 2);
  assert.ok('apns' in iosState);
  assert.equal(iosState.apns.headers['apns-push-type'], 'background');
  assert.equal(iosState.apns.headers['apns-priority'], '5');
  assert.ok('content-available' in iosState.apns.payload.aps);
  assert.equal(iosState.apns.payload.aps['content-available'], 1);
});
