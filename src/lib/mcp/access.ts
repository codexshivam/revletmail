import { createHash, randomBytes } from 'node:crypto';
import { enforceRateLimit } from '@/lib/cache/upstash';
import type { MailUserSession, SharedMailboxAccess } from '@/lib/session';
import type { Scope } from './scopes';

export type Principal = Pick<MailUserSession, 'orgId' | 'userId' | 'email' | 'stalwartAccountId'> & {
  hash: string;
  policy?: 'allow' | 'draft-only' | 'disabled';
  expiresAt: number | null;
  scopes: Scope[];
  sharedMailboxes: SharedMailboxAccess[];
  sharedMailboxAddresses: string[];
  quota: { plan: string; dailyRemaining: number; monthlyRemaining: number };
};

export class AccessError extends Error {
  constructor(readonly status: number) { super('Mail access unavailable'); }
}
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export const origin = () => new URL(process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.NODE_ENV === 'production' ? 'https://mail.revlet.me' : 'http://localhost:9003')).origin;

export async function limit(key: string, count = 60) {
  const rate = await enforceRateLimit({ bucket: 'mcp', key, limit: count, windowSec: 60 });
  if (!rate.allowed) throw new AccessError(429);
}

export async function boundedBytes(stream: ReadableStream<Uint8Array> | null, max: number) {
  if (!stream) throw new AccessError(400);
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new AccessError(413); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function control(path: string, body?: object) {
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  if (!secret) throw new AccessError(503);
  const url = new URL('/api/mail/v1/' + path, process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new AccessError(503);
  }
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(8000), redirect: 'error',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new AccessError(response.status);
  return response.json();
}

export function owner(session: MailUserSession) {
  return { orgId: session.orgId, uid: session.userId, email: session.email, issuedAt: session.iat };
}

export async function issue(identity: ReturnType<typeof owner>, grant: {
  name: string; scopes: Scope[]; allowSend: boolean; days: 30 | 90 | 365 | null;
}) {
  const token = 'rv_mcp_' + randomBytes(32).toString('base64url');
  const result = await control('mcp', { ...identity, ...grant, action: 'create', hash: digest(token) });
  return { token, id: result.id, expiresAt: result.expiresAt };
}

export async function authorize(hash: string): Promise<Principal> {
  const grant = await control('mcp', { action: 'verify', hash });
  const { orgId, userId, email, policy, scopes, quota, expiresAt } = grant;
  const live = await control('session?' + new URLSearchParams({ orgId, userId, email }));
  const box = live.mailbox;
  if (!live.ok || !live.active || live.organization?.id !== orgId || box?.id !== userId ||
      box.primaryEmail !== email || !Array.isArray(box.sharedMailboxes) || !Array.isArray(box.sharedMailboxAddresses)) {
    throw new AccessError(403);
  }
  return { hash: grant.grantHash || hash, orgId, userId, email, policy, scopes, quota, expiresAt, stalwartAccountId: box.stalwartAccountId || undefined,
    sharedMailboxes: box.sharedMailboxes, sharedMailboxAddresses: box.sharedMailboxAddresses };
}
