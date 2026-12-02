import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';
import { callStalwartJmap } from '@/lib/mail-server-client';

/**
 * GET /api/auth/me
 * Verifies the signed session cookie against the control plane using a direct
 * O(1) lookup keyed by organization ID and user ID (no org-wide directory scan).
 * Rejects revoked, suspended, or MFA-pending sessions immediately.
 */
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

  if (session.mfaPending && !session.mfaVerified) {
    return NextResponse.json(
      { ok: false, user: null, mfaPending: true, error: 'MFA verification required.' },
      { status: 403 }
    );
  }

  let updatedSession = { ...session };
  let tokenNeedsRefresh = false;
  let aliasesChanged = false;

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

  if (!internalSecret || !session.orgId || !session.userId) return NextResponse.json({ ok: false, user: null }, { status: 503 });
  if (internalSecret && session.orgId && (session.userId || session.email)) {
    try {
      const qs = new URLSearchParams({
        orgId: session.orgId,
        ...(session.userId ? { userId: session.userId } : {}),
        ...(session.email ? { email: session.email.toLowerCase() } : {}),
      });
      const verifyRes = await fetch(
        `${controlPlaneUrl}/api/mail/v1/session?${qs.toString()}`,
        {
          headers: { Authorization: `Bearer ${internalSecret}` },
          cache: 'no-store',
        }
      );

      if (verifyRes.status === 403 || verifyRes.status === 404) {
        const revokedRes = NextResponse.json(
          { ok: false, user: null, error: 'Mailbox is no longer active.' },
          { status: 401 }
        );
        revokedRes.cookies.delete(SESSION_COOKIE_NAME);
        return revokedRes;
      }

      if (!verifyRes.ok) {
        return NextResponse.json(
          { ok: false, user: null, error: 'Session verification unavailable.' },
          { status: 503 }
        );
      }

      const verifyData = await verifyRes.json();
      const liveMb = verifyData?.mailbox;
      const liveOrg = verifyData?.organization;
      if (!verifyData?.ok || !verifyData?.active || !liveMb) {
        const revokedRes = NextResponse.json(
          { ok: false, user: null, error: 'Mailbox is no longer active.' },
          { status: 401 }
        );
        revokedRes.cookies.delete(SESSION_COOKIE_NAME);
        return revokedRes;
      }

      // Check control-plane session revocation timestamp
      if (
        typeof liveMb.sessionsRevokedAt === 'number' &&
        typeof session.iat === 'number' &&
        session.iat <= liveMb.sessionsRevokedAt
      ) {
        const revokedRes = NextResponse.json(
          { ok: false, user: null, error: 'Session has been revoked.' },
          { status: 401 }
        );
        revokedRes.cookies.delete(SESSION_COOKIE_NAME);
        return revokedRes;
      }

      // Check org-enforced MFA
      if (liveOrg?.enforceMfa && !session.factorVerified) {
        return NextResponse.json(
          { ok: false, user: null, mfaPending: true, error: 'MFA verification required.' },
          { status: 403 }
        );
      }

      const liveAliases: string[] = Array.isArray(liveMb.aliases) ? liveMb.aliases : [];
      const prevAliases: string[] = Array.isArray(session.aliases) ? session.aliases : [];
      aliasesChanged =
        liveAliases.length !== prevAliases.length ||
        liveAliases.some((a) => !prevAliases.includes(a)) ||
        prevAliases.some((a) => !liveAliases.includes(a));

      if (aliasesChanged) {
        updatedSession.aliases = liveAliases;
        tokenNeedsRefresh = true;
      }

      const displayName = liveMb.displayName || session.displayName;
      const primary = liveMb.primaryEmail || session.email;
      const identities = [primary, ...liveAliases].map((email, index) => ({
        id: index ? `id-alias-${session.userId}-${index - 1}` : `id-primary-${session.userId}`,
        name: displayName, email, isPrimary: index === 0, mayDelete: index !== 0,
      }));
      if (primary !== session.email || JSON.stringify(session.identities) !== JSON.stringify(identities)) {
        updatedSession.email = primary;
        updatedSession.identities = identities;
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

      if (
        (liveMb.stalwartAccountId || undefined) !== session.stalwartAccountId
      ) {
        updatedSession.stalwartAccountId = liveMb.stalwartAccountId || undefined;
        tokenNeedsRefresh = true;
      }

      if (Array.isArray(liveMb.sharedMailboxes)) {
        const liveShared = liveMb.sharedMailboxes;
        const prevShared = Array.isArray(session.sharedMailboxes)
          ? session.sharedMailboxes
          : [];
        if (JSON.stringify(liveShared) !== JSON.stringify(prevShared)) {
          updatedSession.sharedMailboxes = liveShared;
          tokenNeedsRefresh = true;
        }
      }
    } catch (err) {
      console.warn('[/api/auth/me] Failed to verify session with control plane:', err);
      return NextResponse.json(
        { ok: false, user: null, error: 'Session verification failed.' },
        { status: 503 }
      );
    }
  }

  // Only sync Stalwart aliases when the alias list actually changed (avoids full Stalwart scan on every load)
  if (aliasesChanged && Array.isArray(updatedSession.aliases) && updatedSession.aliases.length > 0) {
    ensureStalwartAliases(updatedSession.email, updatedSession.aliases).catch(() => {});
  }

  const res = NextResponse.json({
    ok: true,
    user: updatedSession,
  });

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
