import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';
import { callStalwartJmap } from '@/lib/mail-server-client';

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

          if (!liveMb) {
            const revokedRes = NextResponse.json(
              { ok: false, user: null, error: 'Mailbox is no longer active.' },
              { status: 401 }
            );
            revokedRes.cookies.delete(SESSION_COOKIE_NAME);
            return revokedRes;
          }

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

          if (liveMb.role && liveMb.role !== session.role) {
            updatedSession.role = liveMb.role;
            tokenNeedsRefresh = true;
          }

          if (Boolean(liveMb.isCatchAllTarget) !== Boolean(session.isCatchAllTarget)) {
            updatedSession.isCatchAllTarget = Boolean(liveMb.isCatchAllTarget);
            tokenNeedsRefresh = true;
          }

          if (Array.isArray(liveMb.sharedMailboxes)) {
            const liveShared = liveMb.sharedMailboxes;
            const prevShared = Array.isArray(session.sharedMailboxes)
              ? session.sharedMailboxes
              : [];
            const sharedChanged =
              JSON.stringify(liveShared) !== JSON.stringify(prevShared);
            if (sharedChanged) {
              updatedSession.sharedMailboxes = liveShared;
              tokenNeedsRefresh = true;
            }
          }
        }
      } else {
        return NextResponse.json(
          { ok: false, user: null, error: 'Directory verification unavailable.' },
          { status: 503 }
        );
      }
    } catch (err) {
      console.warn('[/api/auth/me] Failed to sync live directory from control plane:', err);
      return NextResponse.json(
        { ok: false, user: null, error: 'Directory verification failed.' },
        { status: 503 }
      );
    }
  }

  // Guarantee Stalwart has active aliases provisioned so incoming SMTP delivery succeeds
  if (Array.isArray(updatedSession.aliases) && updatedSession.aliases.length > 0) {
    ensureStalwartAliases(updatedSession.email, updatedSession.aliases).catch(() => {});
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

async function ensureStalwartAliases(email: string, aliases: string[]) {
  try {
    const [localPart, domainPart] = email.toLowerCase().split('@');
    if (!localPart || !domainPart) return;

    const data = await callStalwartJmap(
      [
        ['x:Account/get', { accountId: 'b', ids: null }, 'accList'],
        ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
      ],
      ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap']
    );
    const accList = data.methodResponses?.find((r: any) => r[0] === 'x:Account/get')?.[1]?.list || [];
    const domList = data.methodResponses?.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];

    const domainObj = domList.find((d: any) => (d.name || '').toLowerCase() === domainPart);
    const domainId = domainObj?.id;
    if (!domainId) return;

    const acc = accList.find(
      (a: any) => (a.emailAddress || '').toLowerCase() === email.toLowerCase()
    );
    if (!acc || !acc.id) return;

    const currentAliasesObj = acc.aliases && typeof acc.aliases === 'object' ? acc.aliases : {};
    const existingNames = new Set(
      Object.values(currentAliasesObj).map((v: any) => (v?.name || '').toLowerCase())
    );

    const cleanAliases = aliases
      .map((a) => a.toLowerCase().trim())
      .filter((a) => a && a !== email.toLowerCase());

    const isMissing = cleanAliases.some((a) => !existingNames.has(a.split('@')[0]));
    if (isMissing) {
      const aliasesMap: Record<string, unknown> = {};
      let idx = 0;
      for (const a of cleanAliases) {
        const [aLocal, aDomain] = a.split('@');
        const aDom = domList.find((d: any) => (d.name || '').toLowerCase() === aDomain) || domainObj;
        if (aLocal && aDom?.id) {
          aliasesMap[String(idx++)] = {
            name: aLocal,
            domainId: aDom.id,
            enable: true,
            description: `${aLocal} alias`,
          };
        }
      }

      await callStalwartJmap(
        [
          ['x:Account/set', { accountId: 'b', update: { [acc.id]: { aliases: aliasesMap } } }, 'updAliases'],
        ],
        ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap']
      );
    }
  } catch (err) {
    console.warn('[/api/auth/me ensureStalwartAliases] Error:', err);
  }
}
