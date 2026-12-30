import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { parsePreferences, pushConfigured, registerDevice, removeDevice } from '@/lib/mail-push';

export const runtime = 'nodejs';

async function handle(req: NextRequest, remove: boolean) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  if (!pushConfigured()) return NextResponse.json({ ok: false, error: 'Push delivery is unavailable.' }, { status: 503 });
  const body = await req.json().catch(() => null);
  const token = body?.token;
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096 ||
      (!remove && !['android', 'ios'].includes(body?.platform))) {
    return NextResponse.json({ ok: false, error: 'Invalid device registration.' }, { status: 400 });
  }
  try {
    if (remove) await removeDevice(auth.session.orgId, auth.session.userId, token);
    else {
      const mailbox = await resolveStalwartAccountIdForSession(auth.session);
      await registerDevice(auth.session.orgId, auth.session.userId, {
        token,
        platform: body.platform,
        preferences: parsePreferences(body.preferences),
        sessionJti: auth.session.jti,
        sessionExp: auth.session.exp,
      }, mailbox, auth.session.email);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: 'Device registration failed.' }, { status: 503 });
  }
}

export const POST = (req: NextRequest) => handle(req, false);
export const DELETE = (req: NextRequest) => handle(req, true);
