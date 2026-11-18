import { NextRequest, NextResponse } from 'next/server';
import { requireSessionAllowPendingMfa } from '@/lib/route-auth';

const MAX_CRASH_PAYLOAD_BYTES = 16 * 1024;

export async function POST(req: NextRequest) {
  const auth = requireSessionAllowPendingMfa(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const raw = await req.text();
    if (!raw || raw.length > MAX_CRASH_PAYLOAD_BYTES) {
      return NextResponse.json(
        { ok: false, error: 'Invalid or oversized telemetry payload.' },
        { status: 400 },
      );
    }

    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');

    const enriched = {
      message: typeof body.message === 'string' ? body.message.slice(0, 1000) : '',
      stack: typeof body.stack === 'string' ? body.stack.slice(0, 4000) : '',
      route: typeof body.route === 'string' ? body.route.slice(0, 200) : '',
      app: 'mail.revlet.me',
      userEmail: session.email,
      orgId: session.orgId,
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
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
