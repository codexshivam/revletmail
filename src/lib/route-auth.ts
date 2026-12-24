import { NextRequest, NextResponse } from 'next/server';
import {
  MailUserSession,
  SESSION_COOKIE_NAME,
  LEGACY_SESSION_COOKIE_NAME,
  STEPUP_COOKIE_NAME,
  getSessionCookieValue,
  computeUaHash,
  verifySessionToken,
  verifyStepUpToken,
} from '@/lib/session';

export type AuthResult =
  | { ok: true; session: MailUserSession }
  | { ok: false; response: NextResponse };

export function requireSessionAllowPendingMfa(req: NextRequest): AuthResult {
  const token = getSessionCookieValue(req.cookies);
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Unauthorized: Missing session.' },
        { status: 401 }
      ),
    };
  }

  const session = verifySessionToken(token, 'session', computeUaHash(req.headers.get('user-agent')));
  if (!session) {
    const res = NextResponse.json(
      { ok: false, error: 'Unauthorized: Invalid or expired session.' },
      { status: 401 }
    );
    res.cookies.delete(SESSION_COOKIE_NAME);
    res.cookies.delete(LEGACY_SESSION_COOKIE_NAME);
    return { ok: false, response: res };
  }

  return { ok: true, session };
}

export function requireSession(req: NextRequest): AuthResult {
  const auth = requireSessionAllowPendingMfa(req);
  if (!auth.ok) return auth;

  if (auth.session.mfaPending || !auth.session.mfaVerified) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'MFA_REQUIRED',
          error: 'Multi-factor authentication verification is required.',
        },
        { status: 403 }
      ),
    };
  }

  return auth;
}

export function requireRole(req: NextRequest, allowedRoles: string[]): AuthResult {
  const auth = requireSession(req);
  if (!auth.ok) return auth;

  const role = auth.session.role || 'MEMBER';
  if (role !== 'ORG_ADMIN' && !allowedRoles.includes(role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: `Forbidden: Requires one of [${allowedRoles.join(', ')}].` },
        { status: 403 }
      ),
    };
  }

  return auth;
}

export function requireStepUpMfa(req: NextRequest, session: MailUserSession): NextResponse | null {
  const headerToken = req.headers.get('x-revlet-stepup') || '';
  const cookieToken = req.cookies.get(STEPUP_COOKIE_NAME)?.value || '';
  if (
    verifyStepUpToken(headerToken, session) ||
    verifyStepUpToken(cookieToken, session)
  ) {
    return null;
  }
  return NextResponse.json(
    {
      ok: false,
      code: 'MFA_STEP_UP_REQUIRED',
      error: 'Step-Up MFA verification is required for this action.',
    },
    { status: 403 }
  );
}
