import { normalizeAddresses } from '@/lib/mail-address-access';
import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';

/**
 * GET /api/mail/directory
 * Deferred organization directory lookup (groups & recipient suggestions).
 * Loaded separately after home navigation so login/inbox never wait on org-wide reads.
 */
export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

  const orgDomain = session.email.split('@')[1] || '';

  if (!internalSecret || !orgDomain) {
    return NextResponse.json({ ok: false, error: 'Directory unavailable.' }, { status: 503 });
  }

  try {
    const dirRes = await fetch(
      `${controlPlaneUrl}/api/mail/v1/directory?${new URLSearchParams({ orgId: session.orgId, viewerId: session.userId })}`,
      {
        headers: { Authorization: `Bearer ${internalSecret}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!dirRes.ok) {
      return NextResponse.json({ ok: false, error: 'Directory unavailable.' }, { status: 503 });
    }
    const dirData = await dirRes.json();
    if (!dirData.ok || dirData.organization?.id !== session.orgId) {
      return NextResponse.json({ ok: false, error: 'Directory unavailable.' }, { status: 503 });
    }
    return NextResponse.json({
      ok: true,
      accountDomains: normalizeAddresses(dirData.organization?.accountDomains ?? session.accountDomains ?? [orgDomain]),
      sharedMailboxes: Array.isArray(dirData.sharedMailboxes) ? dirData.sharedMailboxes.map((box: any) => ({
        id: box.id, displayName: box.displayName, email: box.email, aliases: normalizeAddresses(box.aliases),
      })) : [],
      groups: Array.isArray(dirData.groups) ? dirData.groups.map((group: any) => ({
        id: group.id,
        name: group.name,
        groupEmail: group.groupEmail,
        aliases: normalizeAddresses(group.aliases),
        memberCount: Number.isSafeInteger(group.memberCount) && group.memberCount >= 0 ? group.memberCount : 0,
        isMember: group.isMember === true,
      })) : [],
      mailboxes: Array.isArray(dirData.mailboxes)
        ? dirData.mailboxes.map((m: any) => ({
            id: m.id,
            displayName: m.displayName,
            primaryEmail: m.primaryEmail,
            aliases: normalizeAddresses(m.aliases),
            orgUnitPath: m.orgUnitPath,
          }))
        : [],
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ ok: false, error: 'Directory lookup failed.' }, { status: 503 });
  }
}
