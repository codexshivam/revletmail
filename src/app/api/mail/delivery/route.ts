import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const submissionId = req.nextUrl.searchParams.get('submissionId') || '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(submissionId)) {
    return NextResponse.json({ ok: false, error: 'Invalid delivery lookup.' }, { status: 400 });
  }
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  if (!secret) return NextResponse.json({ ok: false }, { status: 503 });
  const { session } = auth;
  const query = new URLSearchParams({ submissionId, orgId: session.orgId, actorUid: session.userId, ownerEmail: session.email });
  const endpoint = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  try {
    const response = await fetch(`${endpoint}/api/mail/v1/quota?${query}`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
      headers: { Authorization: `Bearer ${secret}` },
    });
    return NextResponse.json(await response.json(), {
      status: response.status, headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
