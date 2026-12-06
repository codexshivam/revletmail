import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';

type LiveMailSessionResult = Awaited<ReturnType<typeof requireSession>>;
type MailSession = Extract<LiveMailSessionResult, { ok: true }>['session'];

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

  try {
    const url = new URL('/api/mail/v1/session', process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
    url.search = new URLSearchParams({ orgId, userId, email }).toString();
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 403 || response.status === 404) return revoked();
    if (!response.ok) return unavailable();
    const data = await response.json();
    if (!data?.ok || !data.active || !data.mailbox) return revoked();
    const revokedAt = data.mailbox.sessionsRevokedAt;
    if (typeof revokedAt === 'number' && revokedAt > 0 && (typeof iat !== 'number' || iat <= revokedAt)) {
      return revoked();
    }
    return { ok: true, session: {
      ...auth.session,
      role: typeof data.mailbox.role === 'string' ? data.mailbox.role : auth.session.role,
      email: typeof data.mailbox.primaryEmail === 'string' ? data.mailbox.primaryEmail : email,
      stalwartAccountId: typeof data.mailbox.stalwartAccountId === 'string' ? data.mailbox.stalwartAccountId : undefined,
      sharedMailboxes: Array.isArray(data.mailbox.sharedMailboxes) ? data.mailbox.sharedMailboxes : undefined,
      sharedMailboxAddresses: Array.isArray(data.mailbox.sharedMailboxAddresses)
        ? data.mailbox.sharedMailboxAddresses : undefined,
      aliases: Array.isArray(data.mailbox.aliases) ? data.mailbox.aliases : undefined,
    } };
  } catch {
    return unavailable();
  }
}
