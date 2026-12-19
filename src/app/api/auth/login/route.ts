import { NextRequest, NextResponse } from 'next/server';
import {
  createSessionToken,
  verifySessionToken,
  computeUaHash,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
  MailUserSession,
} from '@/lib/session';
import { emitSiemAuditEvent } from '@/lib/governance-engine';
import { mailSecurityState } from '@/lib/mail-security-state';
import {
  enforceRateLimit,
  hashKey,
  isUpstashConfigured,
} from '@/lib/cache/upstash';
import { checkRateLimit } from '@/lib/rate-limit';
import { verifyFirebaseAppCheckToken } from '@/lib/firebase-app-check';
import { verifyTurnstileToken } from '@/lib/turnstile';

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ||
      'unknown';
    const ipHash = hashKey(clientIp);

    if (isUpstashConfigured) {
      const ipLimit = await enforceRateLimit({
        key: `login:ip:${ipHash}`,
        limit: 15,
        windowSec: 900,
        bucket: 'auth',
      });
      if (!ipLimit.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Too many sign-in attempts. Please wait and try again.' },
          {
            status: 429,
            headers: { 'Retry-After': String(ipLimit.retryAfterSec) },
          },
        );
      }
    } else {
      const ipLimit = await checkRateLimit(
        `login:ip:${clientIp}`,
        15,
        15 * 60 * 1000
      );
      if (!ipLimit.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Too many sign-in attempts. Please wait and try again.' },
          { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSec) } },
        );
      }
    }

    const body = await req.json().catch(() => ({}));
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !email.includes('@') || email.length > 254 || password.length > 1024 || !password) {
      return NextResponse.json(
        { ok: false, error: 'Please enter both email address and password.' },
        { status: 400 }
      );
    }

    const appCheckHeader = req.headers.get('x-firebase-appcheck');
    if (appCheckHeader) {
      const appCheckResult = await verifyFirebaseAppCheckToken(appCheckHeader);
      if (!appCheckResult.ok) {
        return NextResponse.json(
          { ok: false, error: appCheckResult.error || 'Security verification failed.' },
          { status: 403 }
        );
      }
    } else {
      const turnstileCheck = await verifyTurnstileToken({
        token: body.turnstileToken,
        expectedAction: 'mail-login',
        clientIp: clientIp,
      });
      if (!turnstileCheck.ok) {
        return NextResponse.json(
          { ok: false, error: turnstileCheck.error || 'Security verification failed.' },
          { status: 403 }
        );
      }
    }

    const emailHash = hashKey(email);
    if (isUpstashConfigured) {
      const acctLimit = await enforceRateLimit({
        key: `login:acct:${emailHash}`,
        limit: 8,
        windowSec: 900,
        bucket: 'auth',
      });
      if (!acctLimit.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Too many sign-in attempts for this account. Try again later.' },
          {
            status: 429,
            headers: { 'Retry-After': String(acctLimit.retryAfterSec) },
          },
        );
      }
    } else {
      const acctLimit = await checkRateLimit(`login:acct:${email}`, 8, 15 * 60 * 1000);
      if (!acctLimit.allowed) {
        return NextResponse.json(
          { ok: false, error: 'Too many sign-in attempts for this account. Try again later.' },
          { status: 429, headers: { 'Retry-After': String(acctLimit.retryAfterSec) } },
        );
      }
    }

    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');
    const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

    if (!internalSecret) {
      return NextResponse.json(
        { ok: false, error: 'Mail authentication service configuration missing.' },
        { status: 500 }
      );
    }

    // Call Revlet Control Plane /api/mail/v1/auth
    let res: Response;
    try {
      res = await fetch(`${controlPlaneUrl}/api/mail/v1/auth`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${internalSecret}`,
        },
        body: JSON.stringify({ email, password, webmail: true }),
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
    } catch (fetchErr: any) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Authentication service unavailable.',
        },
        { status: 502 }
      );
    }

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: data.error || 'Authentication failed. Please check your credentials.',
        },
        {
          status: res.status >= 400 && res.status < 600 ? res.status : 401,
          ...(res.status === 429 ? { headers: { 'Retry-After': res.headers.get('Retry-After') || '1' } } : {}),
        }
      );
    }

    const mfaEnabled = Boolean(data.mfa?.enabled);
    const enrolledMethods: string[] = Array.isArray(data.mfa?.methods) ? data.mfa.methods : [];
    const enforceMfa = Boolean(data.organization?.enforceMfa);
    const trustedCookie = req.cookies.get('revletmail_mfa_trusted')?.value;
    const trustedSession = trustedCookie ? verifySessionToken(trustedCookie, 'trusted-device') : null;
    // Bind remembered-device trust strictly to the immutable mailbox userId (never email alone)
    const validDevice = Boolean(
      trustedSession &&
        trustedSession.mfaVerified &&
        (trustedSession.iat ?? 0) > data.mailbox.sessionsRevokedAt &&
        trustedSession.userId === data.mailbox.id &&
        trustedSession.orgId === data.organization.id
    );
    const isTrustedDevice = validDevice && trustedSession && (await mailSecurityState({
      action: 'check', orgId: trustedSession.orgId, userId: trustedSession.userId, jti: trustedSession.jti, iat: trustedSession.iat,
    })).active === true;
    const mfaSetupRequired = enforceMfa && !mfaEnabled;
    const mfaPending = mfaSetupRequired || (mfaEnabled && !isTrustedDevice);
    const authState = mfaSetupRequired
      ? 'mfa_setup_required'
      : mfaPending
      ? 'mfa_verification_required'
      : 'signed_in';

    const sessionPayload: Omit<MailUserSession, 'exp'> = {
      userId: data.mailbox.id,
      email: data.mailbox.primaryEmail,
      role: data.mailbox.role || 'MEMBER',
      orgId: data.organization.id,
      stalwartAccountId: typeof data.mailbox.stalwartAccountId === 'string' ? data.mailbox.stalwartAccountId : undefined,
      mfaPending,
      mfaVerified: !mfaPending,
      uaHash: computeUaHash(req.headers.get('user-agent')),
    };

    const token = createSessionToken(sessionPayload);

    emitSiemAuditEvent({
      orgId: sessionPayload.orgId,
      actorUid: sessionPayload.userId,
      actorEmail: sessionPayload.email,
      action: 'MAIL_USER_LOGIN',
      target: sessionPayload.email,
      metadata: { role: sessionPayload.role, authState, mfaPending },
    }).catch(() => {});

    const response = NextResponse.json({
      ok: true,
      authState,
      mfaRequired: mfaPending,
      mfaEnforceSetup: mfaSetupRequired,
      enrolledMethods,
      user: sessionPayload,
    });

    const isHttps =
      req.nextUrl.protocol === 'https:' ||
      req.headers.get('x-forwarded-proto') === 'https';

    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production' || isHttps,
      sameSite: 'lax',
      path: '/',
      // Pending verification / first-time setup sessions are strictly short-lived (10 min)
      maxAge: mfaPending ? 600 : SESSION_COOKIE_MAX_AGE,
    });

    return response;
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'An unexpected authentication error occurred.' },
      { status: 500 }
    );
  }
}
