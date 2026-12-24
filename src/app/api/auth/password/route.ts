import { NextRequest, NextResponse } from 'next/server';
import {
  createSessionToken,
  computeUaHash,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';

import {
  enforceRateLimit,
  hashKey,
  isUpstashConfigured,
} from '@/lib/cache/upstash';
import { requireSession, requireStepUpMfa } from '@/lib/route-auth';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const auth = requireSession(req);
    if (!auth.ok) return auth.response;
    const { session } = auth;
    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');
    const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

    if (!internalSecret) {
      return NextResponse.json(
        { ok: false, error: 'Mail authentication service configuration missing.' },
        { status: 500 }
      );
    }

    const qs = new URLSearchParams({ orgId: session.orgId, userId: session.userId, email: session.email });
    const mfa = await fetch(`${controlPlaneUrl}/api/mail/v1/mfa?${qs}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${internalSecret}` },
    });
    if (!mfa.ok) return NextResponse.json({ ok: false, error: 'Security verification unavailable.' }, { status: 503 });
    const { enforceMfa, record } = await mfa.json();
    if (enforceMfa || record?.totpEnabled || record?.passkeys?.length || record?.secondaryEmailVerified) {
      const challenge = requireStepUpMfa(req, session);
      if (challenge) return challenge;
    }

    const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    const ipHash = hashKey(clientIp);
    const uidHash = hashKey(`${session.orgId}:${session.userId}`);
    if (isUpstashConfigured) {
      const ipLimit = await enforceRateLimit({ key: `password:ip:${ipHash}`, limit: 5, windowSec: 900, bucket: 'auth' });
      if (!ipLimit.allowed) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
      const acctLimit = await enforceRateLimit({ key: `password:acct:${uidHash}`, limit: 5, windowSec: 900, bucket: 'auth' });
      if (!acctLimit.allowed) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
    } else {
      const limited = await checkRateLimit(`password:${session.orgId}:${session.userId}`, 5);
      if (!limited.allowed) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
    }
    const body = await req.json().catch(() => ({}));
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || currentPassword.length > 1024) {
      return NextResponse.json(
        { ok: false, error: 'Please enter your current password.' },
        { status: 400 }
      );
    }

    if (!newPassword || newPassword.length < 8) {
      return NextResponse.json(
        { ok: false, error: 'New password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    if (newPassword.length > 128) {
      return NextResponse.json(
        { ok: false, error: 'New password must not exceed 128 characters.' },
        { status: 400 }
      );
    }

    if (!/[A-Za-z]/.test(newPassword) || !/[\d\W_]/.test(newPassword)) {
      return NextResponse.json(
        { ok: false, error: 'New password must include at least one letter and one number or symbol.' },
        { status: 400 }
      );
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        { ok: false, error: 'New password must be different from your current password.' },
        { status: 400 }
      );
    }

    // Call Revlet Control Plane /api/mail/v1/password
    let res: Response;
    try {
      res = await fetch(`${controlPlaneUrl}/api/mail/v1/password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${internalSecret}`,
        },
        body: JSON.stringify({
          orgId: session.orgId,
          userId: session.userId,
          email: session.email,
          currentPassword,
          newPassword,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
    } catch (fetchErr: any) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Authentication service unavailable.',
        },
        { status: 502 }
      );
    }

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: data.error || 'Failed to update password. Please check your current password.',
        },
        { status: res.status >= 400 && res.status < 600 ? res.status : 400 }
      );
    }

    // Revoke all prior sessions for this user and issue a fresh rotated session cookie

    const { jti: _jti, iat: _iat, exp: _exp, ...rest } = session;
    const rotatedToken = createSessionToken({ ...rest, uaHash: computeUaHash(req.headers.get('user-agent')), iat: Math.max(Date.now(), data.sessionsRevokedAt + 1) });

    const response = NextResponse.json({
      ok: true,
      message: 'Password updated successfully.',
    });
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: rotatedToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_COOKIE_MAX_AGE,
    });
    return response;
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'An unexpected error occurred.' },
      { status: 500 }
    );
  }
}
