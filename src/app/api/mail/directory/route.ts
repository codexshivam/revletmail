import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';

/**
 * GET /api/mail/directory
 * Deferred organization directory lookup (groups & recipient suggestions).
 * Loaded separately after home navigation so login/inbox never wait on org-wide reads.
 */
export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

  const orgDomain = session.email.split('@')[1] || '';

  if (!internalSecret || !orgDomain) {
    return NextResponse.json({ ok: true, groups: [], mailboxes: [] });
  }

  try {
    const dirRes = await fetch(
      `${controlPlaneUrl}/api/mail/v1/directory?domain=${encodeURIComponent(orgDomain)}&orgId=${encodeURIComponent(session.orgId)}`,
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
      groups: Array.isArray(dirData.groups) ? dirData.groups : [],
      mailboxes: Array.isArray(dirData.mailboxes)
        ? dirData.mailboxes.map((m: any) => ({
            id: m.id,
            displayName: m.displayName,
            primaryEmail: m.primaryEmail,
            orgUnitPath: m.orgUnitPath,
          }))
        : [],
    });
  } catch {
    return NextResponse.json({ ok: false, error: 'Directory lookup failed.' }, { status: 503 });
  }
}
