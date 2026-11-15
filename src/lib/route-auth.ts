import { NextRequest, NextResponse } from 'next/server';
import {
  MailUserSession,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/session';

export type AuthResult =
  | { ok: true; session: MailUserSession }
  | { ok: false; response: NextResponse };

export function requireSession(req: NextRequest): AuthResult {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Unauthorized: Missing session.' },
        { status: 401 }
      ),
    };
  }

  const session = verifySessionToken(token);
  if (!session) {
    const res = NextResponse.json(
      { ok: false, error: 'Unauthorized: Invalid or expired session.' },
      { status: 401 }
    );
    res.cookies.delete(SESSION_COOKIE_NAME);
    return { ok: false, response: res };
  }

  return { ok: true, session };
}

export function requireOrgAdmin(req: NextRequest): AuthResult {
  const auth = requireSession(req);
  if (!auth.ok) return auth;

  if (auth.session.role !== 'ORG_ADMIN') {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Forbidden: ORG_ADMIN role required.' },
        { status: 403 }
      ),
    };
  }

  return auth;
}
