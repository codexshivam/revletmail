import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  STEPUP_COOKIE_NAME,
  verifySessionToken,
  revokeSession,
} from '@/lib/session';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const session = verifySessionToken(token);
    if (session) {
      revokeSession(session.jti, session.exp);
    }
  }

  const secure = process.env.NODE_ENV === 'production';
  const response = NextResponse.json({ ok: true });
  for (const name of [SESSION_COOKIE_NAME, STEPUP_COOKIE_NAME, 'revletmail_mfa_trusted']) {
    response.cookies.set({
      name,
      value: '',
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  }
  return response;
}
