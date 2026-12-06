import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';

type LiveMailSessionResult = Awaited<ReturnType<typeof requireSession>>;
type MailSession = Extract<LiveMailSessionResult, { ok: true }>['session'];

type CachedLiveSession = {
  expiresAt: number;
  session: MailSession & { sharedMailboxAddresses?: string[] };
};

const LIVE_SESSION_TTL_MS = 30_000;
const LIVE_SESSION_CACHE_MAX = 500;
const liveSessionCache = new Map<string, CachedLiveSession>();

export async function requireLiveMailSession(req: NextRequest): Promise<
  Exclude<LiveMailSessionResult, { ok: true }> |
  { ok: true; session: MailSession & { sharedMailboxAddresses?: string[] } }
> {
  const auth = requireSession(req);
  if (!auth.ok) return auth;
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  const { orgId, userId, email, iat } = auth.session;
  const unavailable = () => ({ ok: false as const, response: NextResponse.json(
    { ok: false, error: 'Mailbox verification unavailable.' }, { status: 503 },
  ) });
  const revoked = () => ({ ok: false as const, response: NextResponse.json(
    { ok: false, error: 'Mailbox session is no longer active.' }, { status: 401 },
  ) });
  if (!secret || !orgId || !userId) return unavailable();

  const cacheKey = `${orgId}:${userId}:${email}:${iat ?? 0}`;
  const cached = liveSessionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, session: { ...auth.session, ...cached.session } };
  }

  try {
    const url = new URL('/api/mail/v1/session', process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
    url.search = new URLSearchParams({ orgId, userId, email }).toString();
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 403 || response.status === 404) {
      liveSessionCache.delete(cacheKey);
      return revoked();
    }
    if (!response.ok) return unavailable();
    const data = await response.json();
    if (!data?.ok || !data.active || !data.mailbox) {
      liveSessionCache.delete(cacheKey);
      return revoked();
    }
    const revokedAt = data.mailbox.sessionsRevokedAt;
    if (typeof revokedAt === 'number' && revokedAt > 0 && (typeof iat !== 'number' || iat <= revokedAt)) {
      liveSessionCache.delete(cacheKey);
      return revoked();
    }
    const verifiedSession: MailSession & { sharedMailboxAddresses?: string[] } = {
      ...auth.session,
      role: typeof data.mailbox.role === 'string' ? data.mailbox.role : auth.session.role,
      email: typeof data.mailbox.primaryEmail === 'string' ? data.mailbox.primaryEmail : email,
      stalwartAccountId: typeof data.mailbox.stalwartAccountId === 'string' ? data.mailbox.stalwartAccountId : undefined,
      sharedMailboxes: Array.isArray(data.mailbox.sharedMailboxes) ? data.mailbox.sharedMailboxes : undefined,
      sharedMailboxAddresses: Array.isArray(data.mailbox.sharedMailboxAddresses)
        ? data.mailbox.sharedMailboxAddresses : undefined,
      aliases: Array.isArray(data.mailbox.aliases) ? data.mailbox.aliases : undefined,
    };
    if (liveSessionCache.size >= LIVE_SESSION_CACHE_MAX) {
      const oldestKey = liveSessionCache.keys().next().value;
      if (oldestKey) liveSessionCache.delete(oldestKey);
    }
    liveSessionCache.set(cacheKey, {
      expiresAt: Date.now() + LIVE_SESSION_TTL_MS,
      session: verifiedSession,
    });
    return { ok: true, session: verifiedSession };
  } catch {
    return unavailable();
  }
}
