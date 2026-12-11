import { clearSessionCookies } from '@/lib/session-cookies';
import { mailSessionEndReason, normalizeAddresses } from '@/lib/mail-address-access';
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
  const { orgId, userId, email, iat, jti } = auth.session;
  const unavailable = () => ({ ok: false as const, response: NextResponse.json(
    { ok: false, error: 'Mailbox verification unavailable.' }, { status: 503 },
  ) });
  const revoked = (status?: unknown) => {
    const response = NextResponse.json(
      { ok: false, reason: mailSessionEndReason(status), error: 'Mailbox session is no longer active.' },
      { status: 401 },
    );
    clearSessionCookies(response);
    return { ok: false as const, response };
  };
  if (!secret || !orgId || !userId || !jti) return unavailable();

  try {
    const url = new URL('/api/mail/v1/session', process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
    url.search = new URLSearchParams({ orgId, userId, email, jti }).toString();
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 403 || response.status === 404) {
      const rejection = await response.json().catch(() => null);
      return revoked(rejection?.status);
    }
    if (!response.ok) return unavailable();
    const data = await response.json();
    if (data?.active === false) {
      return revoked(data?.status);
    }
    if (data?.ok !== true || data.active !== true || data.organization?.id !== orgId ||
        data.mailbox?.id !== userId || typeof data.mailbox.primaryEmail !== 'string' ||
        !data.mailbox.primaryEmail || typeof data.mailbox.role !== 'string') return unavailable();
    if (data.organization?.enforceMfa === true && auth.session.factorVerified !== true) return revoked();
    const revokedAt = data.mailbox.sessionsRevokedAt;
    if (typeof revokedAt === 'number' && revokedAt > 0 && (typeof iat !== 'number' || iat <= revokedAt)) {
      return revoked();
    }
    const verifiedSession: MailSession & { sharedMailboxAddresses?: string[] } = {
      ...auth.session,
      role: data.mailbox.role,
      email: data.mailbox.primaryEmail,
      stalwartAccountId: typeof data.mailbox.stalwartAccountId === 'string' ? data.mailbox.stalwartAccountId : undefined,
      accountDomains: normalizeAddresses(data.organization?.accountDomains ?? [data.organization?.domain]),
      sharedMailboxes: Array.isArray(data.mailbox.sharedMailboxes) ? data.mailbox.sharedMailboxes : undefined,
      sharedMailboxAddresses: Array.isArray(data.mailbox.sharedMailboxAddresses)
        ? normalizeAddresses(data.mailbox.sharedMailboxAddresses) : undefined,
      aliases: Array.isArray(data.mailbox.aliases) ? data.mailbox.aliases : undefined,
    };
    return { ok: true, session: verifiedSession };
  } catch {
    return unavailable();
  }
}
