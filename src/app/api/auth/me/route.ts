import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  createSessionToken,
  computeUaHash,
  computeSlidingSessionExp,
  getSessionCookieValue,
  SESSION_COOKIE_NAME,
  LEGACY_SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
} from '@/lib/session';
import { removeAllDevicesForAccount } from '@/lib/mail-push';
import { enforceRateLimit, hashKey, isUpstashConfigured } from '@/lib/cache/upstash';
import { checkRateLimit } from '@/lib/rate-limit';

/**
 * GET /api/auth/me
 * Verifies the signed session cookie against the control plane using a direct
 * O(1) lookup keyed by organization ID and user ID (no org-wide directory scan).
 * Rejects revoked, suspended, or MFA-pending sessions immediately.
 */
export async function GET(req: NextRequest) {
  const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
  const ipHash = hashKey(clientIp);
  const ipLimit = isUpstashConfigured
    ? await enforceRateLimit({ key: `auth:me:ip:${ipHash}`, limit: 60, windowSec: 60, bucket: 'auth' })
    : await checkRateLimit(`auth:me:ip:${ipHash}`, 60, 60_000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { ok: false, user: null, error: 'Too many session checks.' },
      { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSec) } }
    );
  }

  const token = getSessionCookieValue(req.cookies);
  if (!token) {
    return NextResponse.json({ ok: false, user: null }, { status: 401 });
  }

  const session = verifySessionToken(token, 'session', computeUaHash(req.headers.get('user-agent')));
  if (!session) {
    const res = NextResponse.json({ ok: false, user: null }, { status: 401 });
    res.cookies.delete(SESSION_COOKIE_NAME);
    res.cookies.delete(LEGACY_SESSION_COOKIE_NAME);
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

  const controlPlaneUrl = (
    process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
  ).replace(/\/$/, '');
  const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

  if (!internalSecret || !session.orgId || !session.userId) return NextResponse.json({ ok: false, user: null }, { status: 503 });
  let verifyData: any;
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
          signal: AbortSignal.timeout(5000),
        }
      );

      if (verifyRes.status === 403 || verifyRes.status === 404) {
        void removeAllDevicesForAccount(session.orgId, session.userId).catch(() => {});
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

      verifyData = await verifyRes.json();
      const liveMb = verifyData?.mailbox;
      const liveOrg = verifyData?.organization;
      if (!verifyData?.ok || !verifyData?.active || !liveMb) {
        void removeAllDevicesForAccount(session.orgId, session.userId).catch(() => {});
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
        void removeAllDevicesForAccount(session.orgId, session.userId).catch(() => {});
        const revokedRes = NextResponse.json(
          { ok: false, user: null, error: 'Session has been revoked.' },
          { status: 401 }
        );
        revokedRes.cookies.delete(SESSION_COOKIE_NAME);
        return revokedRes;
      }

      // Check org-enforced MFA (requires actual second-factor verification)
      if (liveOrg?.enforceMfa && !session.factorVerified) {
        return NextResponse.json(
          { ok: false, user: null, mfaPending: true, error: 'MFA verification required.' },
          { status: 403 }
        );
      }

      // Sync role from control plane if changed
      if (liveMb.role && liveMb.role !== session.role) {
        updatedSession.role = liveMb.role;
        tokenNeedsRefresh = true;
      }

      const accountId = typeof liveMb.stalwartAccountId === 'string' ? liveMb.stalwartAccountId : undefined;
      if (accountId !== session.stalwartAccountId) {
        updatedSession.stalwartAccountId = accountId;
        tokenNeedsRefresh = true;
      }

      // Sync email from control plane if changed
      if (liveMb.primaryEmail && liveMb.primaryEmail !== session.email) {
        updatedSession.email = liveMb.primaryEmail;
        tokenNeedsRefresh = true;
      }
    } catch (err) {
      console.warn('[/api/auth/me] Failed to verify session with control plane:', err);
      return NextResponse.json(
        { ok: false, user: null, error: 'Session verification failed.' },
        { status: 503 }
      );
    }
  }

  // Build full user object from control plane data for the API response.
  // Session cookie only holds minimal claims; full profile is fetched on demand.
  const fullUser = {
    ...updatedSession,
    email: verifyData?.mailbox?.primaryEmail || updatedSession.email,
    displayName: verifyData?.mailbox?.displayName || '',
    firstName: verifyData?.mailbox?.firstName || '',
    lastName: verifyData?.mailbox?.lastName || '',
    orgDomain: verifyData?.organization?.domain || '',
    orgName: verifyData?.organization?.name || '',
    aliases: Array.isArray(verifyData?.mailbox?.aliases) ? verifyData.mailbox.aliases : [],
    sharedMailboxes: Array.isArray(verifyData?.mailbox?.sharedMailboxes) ? verifyData.mailbox.sharedMailboxes : [],
    orgUnitPath: verifyData?.mailbox?.orgUnitPath || '/',
    isCatchAllTarget: Boolean(verifyData?.mailbox?.isCatchAllTarget),
    enforceMfa: Boolean(verifyData?.organization?.enforceMfa),
    allowUserSelfMigration: Boolean(verifyData?.organization?.allowUserSelfMigration),
    enrolledMethods: verifyData?.mailbox?.enrolledMethods || [],
    stalwartAccountId: verifyData?.mailbox?.stalwartAccountId || undefined,
    identities: Array.isArray(verifyData?.mailbox?.identities) ? verifyData.mailbox.identities : [],
  };

  const res = NextResponse.json({
    ok: true,
    user: fullUser,
  });

  const slidingExp = computeSlidingSessionExp(updatedSession);
  if (slidingExp !== null) {
    updatedSession.exp = slidingExp;
    tokenNeedsRefresh = true;
  }

  if (tokenNeedsRefresh) {
    updatedSession.uaHash = computeUaHash(req.headers.get('user-agent'));
    const newToken = createSessionToken(updatedSession);
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: newToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: Math.max(
        60,
        Math.min(
          SESSION_COOKIE_MAX_AGE,
          Math.floor((updatedSession.exp - Date.now()) / 1000)
        )
      ),
    });
  }

  return res;
}
