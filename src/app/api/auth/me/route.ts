import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, user: null }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    const res = NextResponse.json({ ok: false, user: null }, { status: 401 });
    res.cookies.delete(SESSION_COOKIE_NAME);
    return res;
  }

  let updatedSession = { ...session };
  let groups: any[] = [];
  let mailboxes: any[] = [];
  let tokenNeedsRefresh = false;

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

  // Dynamically resolve live principal directory so any newly added aliases or distribution groups
  // take effect in real-time without requiring the user to clear cookies or relog
  if (internalSecret && session.orgDomain) {
    try {
      const dirRes = await fetch(
        `${controlPlaneUrl}/api/mail/v1/directory?domain=${encodeURIComponent(session.orgDomain)}`,
        {
          headers: {
            Authorization: `Bearer ${internalSecret}`,
          },
          cache: 'no-store',
        }
      );

      if (dirRes.ok) {
        const dirData = await dirRes.json();
        if (dirData.ok) {
          groups = Array.isArray(dirData.groups) ? dirData.groups : [];
          mailboxes = Array.isArray(dirData.mailboxes) ? dirData.mailboxes : [];

          const liveMb = mailboxes.find(
            (m: any) =>
              (m.id && m.id === session.userId) ||
              (m.primaryEmail && m.primaryEmail.toLowerCase() === session.email.toLowerCase())
          );

          if (liveMb) {
            const liveAliases: string[] = Array.isArray(liveMb.aliases) ? liveMb.aliases : [];
            const prevAliases: string[] = Array.isArray(session.aliases) ? session.aliases : [];

            // Detect if aliases list has changed
            const aliasesChanged =
              liveAliases.length !== prevAliases.length ||
              liveAliases.some((a) => !prevAliases.includes(a)) ||
              prevAliases.some((a) => !liveAliases.includes(a));

            if (aliasesChanged) {
              updatedSession.aliases = liveAliases;
              tokenNeedsRefresh = true;
            }

            if (liveMb.displayName && liveMb.displayName !== session.displayName) {
              updatedSession.displayName = liveMb.displayName;
              tokenNeedsRefresh = true;
            }

            if (Boolean(liveMb.isCatchAllTarget) !== Boolean(session.isCatchAllTarget)) {
              updatedSession.isCatchAllTarget = Boolean(liveMb.isCatchAllTarget);
              tokenNeedsRefresh = true;
            }
          }
        }
      }
    } catch (err) {
      console.warn('[/api/auth/me] Failed to sync live directory from control plane:', err);
    }
  }

  const res = NextResponse.json({
    ok: true,
    user: updatedSession,
    groups,
    mailboxes,
  });

  // Re-issue cookie if live aliases or display name changed
  if (tokenNeedsRefresh) {
    const newToken = createSessionToken(updatedSession);
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: newToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_COOKIE_MAX_AGE,
    });
  }

  return res;
}
