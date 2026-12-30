import { createHash, createHmac, createSign, timingSafeEqual } from 'node:crypto';
import { cache, isUpstashConfigured } from './cache/upstash';

export type PushPreferences = { enabled: boolean; sender: boolean; subject: boolean; preview: boolean; importantOnly: boolean; sound: boolean };
export type PushDevice = {
  token: string;
  platform: 'android' | 'ios';
  preferences: PushPreferences;
  registeredAt?: number;
  sessionJti?: string;
  sessionExp?: number;
};
export type DeliveryEvent = {
  orgId: string; userId: string; emailId: string; threadId: string;
  kind?: 'mail' | 'state'; senderName?: string; senderEmail?: string; subject?: string; preview?: string; unreadCount?: number; important?: boolean;
};

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const accountKey = (org: string, user: string) => `mail-push:v1:${hash(JSON.stringify([org, user]))}`;
export const deviceKey = (token: string) => hash(token);
export const pushConfigured = () => isUpstashConfigured &&
  Boolean(process.env.FCM_PROJECT_ID && process.env.FCM_CLIENT_EMAIL && process.env.FCM_PRIVATE_KEY);

export function verifyDeliverySignature(body: string, timestamp: string, signature: string, secret: string, now = Date.now()) {
  if (!secret || !/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > 300_000 ||
      !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function parsePreferences(value: unknown): PushPreferences {
  const p = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { enabled: p.enabled === true, sender: p.sender === true, subject: p.subject === true, preview: p.preview === true,
    importantOnly: p.importantOnly === true, sound: p.sound !== false };
}

export function pushContent(event: DeliveryEvent, prefs: PushPreferences) {
  const title = prefs.sender ? (event.senderName || event.senderEmail || 'Revlet Mail').slice(0, 100) : 'Revlet Mail';
  const body = [
    ifPresent(prefs.subject, event.subject),
    ifPresent(prefs.preview, event.preview),
  ].filter(Boolean).join('\n').slice(0, 240) || 'New email received';
  return { title, body };
}
function ifPresent(enabled: boolean, value?: string) { return enabled && typeof value === 'string' ? value.trim() : ''; }

export async function registerDevice(org: string, user: string, device: PushDevice, stalwartAccountId: string, email: string) {
  const key = accountKey(org, user);
  await cache.hset(key, { [deviceKey(device.token)]: { ...device, registeredAt: Date.now() } });
  await cache.expire(key, 90 * 86400);
  const index = `mail-push-token:v1:${deviceKey(device.token)}`;
  await cache.sadd(index, key);
  await cache.expire(index, 90 * 86400);
  await cache.hset('mail-push-accounts:v1', { [key]: { orgId: org, userId: user, stalwartAccountId, email, updatedAt: Date.now() } });
}
export async function removeDevice(org: string, user: string, token: string) {
  const key = accountKey(org, user);
  await cache.hdel(key, deviceKey(token));
  await cache.srem(`mail-push-token:v1:${deviceKey(token)}`, key);
  if (await cache.hlen(key) === 0) {
    await cache.hdel('mail-push-accounts:v1', key);
    await cache.del(`${key}:unread`);
  }
}
export async function removeDevicesForSession(org: string, user: string, jti?: string) {
  if (!jti || !pushConfigured()) return;
  const values = await cache.hgetall<Record<string, PushDevice>>(accountKey(org, user));
  const matches = Object.values(values || {}).filter(d => d?.token && d.sessionJti === jti);
  await Promise.all(matches.map(d => removeDevice(org, user, d.token)));
}
export async function removeAllDevicesForAccount(org: string, user: string) {
  if (!pushConfigured()) return;
  const values = await cache.hgetall<Record<string, PushDevice>>(accountKey(org, user));
  const devices = Object.values(values || {}).filter(d => d?.token);
  await Promise.all(devices.map(d => removeDevice(org, user, d.token)));
}
export async function listDevices(org: string, user: string): Promise<PushDevice[]> {
  const values = await cache.hgetall<Record<string, PushDevice>>(accountKey(org, user));
  const devices = Object.values(values || {}).filter(d => d?.token);
  const now = Date.now();
  const isExpired = (d: PushDevice) =>
    !d.registeredAt ||
    now - d.registeredAt >= 90 * 86400000 ||
    (typeof d.sessionExp === 'number' && d.sessionExp <= now);
  await Promise.all(devices.filter(isExpired).map(d => removeDevice(org, user, d.token)));
  return devices.filter(d => !isExpired(d) && d.preferences?.enabled);
}

let access: { token: string; expires: number } | undefined;
async function fcmAccessToken() {
  if (access && access.expires > Date.now() + 60_000) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const payload = [
    encode({ alg: 'RS256', typ: 'JWT' }),
    encode({ iss: process.env.FCM_CLIENT_EMAIL, scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }),
  ].join('.');
  const signature = createSign('RSA-SHA256').update(payload)
    .sign((process.env.FCM_PRIVATE_KEY || '').replace(/\\n/g, '\n'), 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${payload}.${signature}`,
    }), signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('Push authentication failed');
  const data = await res.json();
  if (typeof data.access_token !== 'string') throw new Error('Push authentication failed');
  access = { token: data.access_token, expires: Date.now() + Number(data.expires_in || 3600) * 1000 };
  return access.token;
}

async function deviceBadge(event: DeliveryEvent, token: string) {
  const key = accountKey(event.orgId, event.userId);
  if (Number.isSafeInteger(event.unreadCount) && event.unreadCount! >= 0) {
    await cache.set(`${key}:unread`, event.unreadCount, { ex: 90 * 86400 });
  }
  const accounts = await cache.smembers<string[]>(`mail-push-token:v1:${deviceKey(token)}`);
  const counts = await Promise.all(accounts.map(async account => {
    // Ignore expired registrations.
    const device = await cache.hget<PushDevice>(account, deviceKey(token));
    if (
      !device?.registeredAt ||
      Date.now() - device.registeredAt >= 90 * 86400000 ||
      (typeof device.sessionExp === 'number' && device.sessionExp <= Date.now())
    ) {
      return 0;
    }
    return Number(await cache.get(`${account}:unread`) || 0);
  }));
  return counts.reduce((sum, count) => sum + count, 0);
}

export function buildFcmMessage(event: DeliveryEvent, device: PushDevice, badge: number) {
  const effective: DeliveryEvent =
    event.kind !== 'state' && device.preferences.importantOnly && !event.important
      ? { ...event, kind: 'state' }
      : event;
  const isState = effective.kind === 'state';
  const notification = pushContent(effective, device.preferences);
  const collapseSuffix = hash(JSON.stringify([effective.orgId, effective.userId])).slice(0, 16);
  const apnsExpiration = String(Math.floor(Date.now() / 1000) + (isState ? 3600 : 86400));

  return {
    token: device.token,
    data: {
      type: effective.kind || 'mail',
      orgId: effective.orgId,
      accountId: effective.userId,
      emailId: effective.emailId,
      threadId: effective.threadId,
      important: String(effective.important === true),
      ...(device.preferences.sender && (effective.senderName || effective.senderEmail)
        ? { senderName: (effective.senderName || effective.senderEmail || '').slice(0, 100) }
        : {}),
      ...(device.preferences.sender && effective.senderEmail
        ? { senderEmail: effective.senderEmail.slice(0, 200) }
        : {}),
      ...(device.preferences.subject && effective.subject
        ? { subject: effective.subject.slice(0, 200) }
        : {}),
      ...(device.preferences.preview && effective.preview
        ? { preview: effective.preview.slice(0, 240) }
        : {}),
      unreadCount: String(badge),
    },
    ...(device.platform === 'android'
      ? {
          android: isState
            ? {
                priority: 'normal' as const,
                ttl: '3600s',
                collapse_key: `state_${collapseSuffix}`,
              }
            : {
                priority: 'high' as const,
                ttl: '86400s',
                direct_boot_ok: true,
              },
        }
      : {
          apns: {
            headers: {
              'apns-push-type': isState ? 'background' : 'alert',
              'apns-priority': isState ? '5' : '10',
              'apns-expiration': apnsExpiration,
              'apns-collapse-id': hash(
                JSON.stringify([effective.orgId, effective.userId, effective.emailId]),
              ),
            },
            payload: {
              aps: isState
                ? { 'content-available': 1, badge }
                : {
                    alert: { title: notification.title, body: notification.body },
                    ...(device.preferences.sound !== false ? { sound: 'default' } : {}),
                    'interruption-level': 'active',
                    category: 'revlet_mail_message',
                    'thread-id': hash(
                      JSON.stringify([effective.orgId, effective.userId, effective.threadId]),
                    ),
                    badge,
                  },
            },
          },
        }),
  };
}

export async function sendDevicePush(event: DeliveryEvent, device: PushDevice) {
  const accessToken = await fcmAccessToken();
  const badge = await deviceBadge(event, device.token);
  const message = buildFcmMessage(event, device, badge);
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(process.env.FCM_PROJECT_ID!)}/messages:send`, {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const invalid = data?.error?.details?.some((d: { errorCode?: string }) => d.errorCode === 'UNREGISTERED');
    return invalid ? 'invalid' as const : 'failed' as const;
  }
  return 'sent' as const;
}

export async function deliverPush(event: DeliveryEvent) {
  const devices = await listDevices(event.orgId, event.userId);
  let failed = false;
  await Promise.all(devices.map(async device => {
    const key = `mail-push-delivery:v1:${hash(JSON.stringify([event.orgId, event.userId, event.emailId, deviceKey(device.token)]))}`;
    const acquired = await cache.set(key, 'working', { nx: true, ex: 120 });
    if (!acquired) {
      if (await cache.get(key) !== 'sent') failed = true;
      return;
    }
    try {
      const result = await sendDevicePush(event, device);
      if (result === 'failed') throw new Error('Delivery failed');
      if (result === 'invalid') await removeDevice(event.orgId, event.userId, device.token);
      await cache.set(key, 'sent', { ex: 7 * 86400 });
    } catch {
      failed = true;
      await cache.del(key);
    }
  }));
  return !failed;
}

export type PushAccount = { orgId: string; userId: string; stalwartAccountId: string; email: string; updatedAt: number };

export async function reconcilePushAccounts(
  getUnread: (account: PushAccount) => Promise<number>,
) {
  const [cursor, entries] = await cache.hscan('mail-push-accounts:v1',
    await cache.get<number>('mail-push-scan-cursor:v1') || 0, { count: 50 });
  for (let i = 0; i < entries.length; i += 2) {
    const key = String(entries[i]);
    const account = entries[i + 1] as unknown as PushAccount;
    if (!account || Date.now() - account.updatedAt > 90 * 86400000 || !await cache.exists(key)) {
      await cache.hdel('mail-push-accounts:v1', key);
      continue;
    }
    try {
      const unread = await getUnread(account);
      const previous = await cache.get<number>(`${key}:reconciled`);
      if (previous !== unread) {
        const event: DeliveryEvent = { kind: 'state', orgId: account.orgId, userId: account.userId,
          emailId: `unread-${unread}-${Date.now()}`, threadId: 'state', unreadCount: unread };
        if (await deliverPush(event)) await cache.set(`${key}:reconciled`, unread, { ex: 90 * 86400 });
      }
    } catch {
      // The next scan retries unavailable mailboxes.
    }
  }
  await cache.set('mail-push-scan-cursor:v1', cursor, { ex: 86400 });
}
