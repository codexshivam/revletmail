import { NextRequest, NextResponse } from 'next/server';
import { requireSessionAllowPendingMfa } from '@/lib/route-auth';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const auth = requireSessionAllowPendingMfa(req);
    const session = auth.ok ? auth.session : null;
    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');

    const enriched = {
      ...body,
      app: 'mail.revlet.me',
      userEmail: body.userEmail || session?.email || null,
      orgId: body.orgId || session?.orgId || null,
    };

    await fetch(`${controlPlaneUrl}/api/telemetry/crash`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(enriched),
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
