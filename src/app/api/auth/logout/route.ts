import { mailSecurityState } from '@/lib/mail-security-state';
import { removeDevicesForSession } from '@/lib/mail-push';
import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  LEGACY_SESSION_COOKIE_NAME,
  STEPUP_COOKIE_NAME,
  getSessionCookieValue,
  verifySessionToken,
} from '@/lib/session';

export async function POST(req: NextRequest) {
  const tokens = [
    verifySessionToken(getSessionCookieValue(req.cookies) || ''),
    verifySessionToken(req.cookies.get('revletmail_mfa_trusted')?.value || '', 'trusted-device'),
  ];
  const activeSession = tokens[0];
  const writes = await Promise.allSettled([
    ...tokens.filter(token => token !== null).map(session =>
      mailSecurityState({ action: 'revoke', orgId: session.orgId, userId: session.userId, jti: session.jti, exp: session.exp })
    ),
    ...(activeSession
      ? [removeDevicesForSession(activeSession.orgId, activeSession.userId, activeSession.jti).catch(() => {})]
      : []),
  ]);
  const revoked = writes.every(result => result.status === 'fulfilled');

  const isHttps =
    req.nextUrl.protocol === 'https:' ||
    req.headers.get('x-forwarded-proto') === 'https';
  const secure = process.env.NODE_ENV === 'production' || isHttps;
  const response = NextResponse.json(
    { ok: revoked },
    { status: revoked ? 200 : 503, headers: { 'Cache-Control': 'private, no-store' } }
  );
  for (const name of [SESSION_COOKIE_NAME, LEGACY_SESSION_COOKIE_NAME, STEPUP_COOKIE_NAME, 'revletmail_mfa_trusted']) {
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
