import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  createSessionToken,
  revokeAllUserSessions,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!token) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized: Session expired. Please log in again.' },
        { status: 401 }
      );
    }

    const session = verifySessionToken(token);
    if (!session) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized: Invalid session. Please log in again.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword) {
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
      });
    } catch (fetchErr: any) {
      return NextResponse.json(
        {
          ok: false,
          error: `Could not reach authentication service: ${fetchErr?.message || 'Network error'}`,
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
    revokeAllUserSessions(session.userId);
    const { jti: _jti, iat: _iat, exp: _exp, ...rest } = session;
    const rotatedToken = createSessionToken(rest);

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
      { ok: false, error: err?.message || 'An unexpected error occurred.' },
      { status: 500 }
    );
  }
}
