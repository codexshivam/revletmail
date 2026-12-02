import { mailSecurityState } from '@/lib/mail-security-state';
import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  STEPUP_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/session';

export async function POST(req: NextRequest) {
  const tokens = [
    verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value || ''),
    verifySessionToken(req.cookies.get('revletmail_mfa_trusted')?.value || '', 'trusted-device'),
  ];
  const writes = await Promise.allSettled(tokens.filter(token => token !== null).map(session =>
    mailSecurityState({ action: 'revoke', orgId: session.orgId, userId: session.userId, jti: session.jti, exp: session.exp })
  ));
  const revoked = writes.every(result => result.status === 'fulfilled');

  const secure = process.env.NODE_ENV === 'production';
  const response = NextResponse.json({ ok: revoked }, { status: revoked ? 200 : 503 });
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
