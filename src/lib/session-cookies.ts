import type { NextResponse } from 'next/server';

export const LEGACY_SESSION_COOKIE_NAME = 'revlet_mail_session';
export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === 'production' ? '__Host-revlet_mail_session' : LEGACY_SESSION_COOKIE_NAME;

export function clearSessionCookies(response: NextResponse) {
  for (const name of new Set([SESSION_COOKIE_NAME, LEGACY_SESSION_COOKIE_NAME])) {
    response.cookies.set({
      name,
      value: '',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 0,
      expires: new Date(0),
    });
  }
}
