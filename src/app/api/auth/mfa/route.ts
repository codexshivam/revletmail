import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  enforceRateLimit,
  hashKey,
  isUpstashConfigured,
} from '@/lib/cache/upstash';
import { mailSecurityState } from '@/lib/mail-security-state';
import { checkRateLimit } from '@/lib/rate-limit';
import { requireStepUpMfa, requireSessionAllowPendingMfa } from '@/lib/route-auth';
import {
  createSessionToken,
  createStepUpToken,
  computeUaHash,
  MailUserSession,
  SESSION_COOKIE_MAX_AGE,
  SESSION_COOKIE_NAME,
  STEPUP_COOKIE_NAME,
} from '@/lib/session';
import { emitSiemAuditEvent } from '@/lib/governance-engine';
import {
  resolveExpectedRpId,
  StoredPasskey,
  verifyPasskeyAssertion,
  verifyPasskeyRegistration,
} from '@/lib/webauthn-verify';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

interface UserMfaRecord {
  version?: number;
  pendingEmail?: string;
  lastTotpStep?: number;
  totpEnabled: boolean;
  totpSecret?: string;
  totpPendingSecret?: string;
  totpEnrollment?: { sessionId: string; expiresAt: number };
  passkeys: StoredPasskey[];
  pendingChallenge?: { challenge: string; type: 'create' | 'get'; expiresAt: number; sessionId?: string };
  secondaryEmail?: string;
  secondaryEmailVerified: boolean;
  secondaryOtpHash?: string;
  secondaryOtpExpiresAt?: number;
  secondaryOtpSessionId?: string;
  backupCodes?: Array<{ hash: string; usedAt?: string }>;
}

function getMfaControlPlane() {
  const url = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const secret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  return { url, secret };
}

async function loadMfaRecord(
  orgId: string,
  email: string,
  userId: string
): Promise<{ rec: UserMfaRecord; enforceMfa: boolean }> {
  const { url, secret } = getMfaControlPlane();
  if (!secret) throw new Error('MFA service unavailable.');
  const qs = new URLSearchParams({ orgId, email, userId });
  const res = await fetch(`${url}/api/mail/v1/mfa?${qs}`, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('MFA service unavailable.');
  const data = await res.json();
  if (!data.ok) throw new Error('MFA service unavailable.');
  const enforceMfa = Boolean(data.enforceMfa);
  if (data.record) {
    const merged: UserMfaRecord = {
      version: data.record.version ?? 0,
      pendingEmail: data.record.pendingEmail,
      lastTotpStep: data.record.lastTotpStep,
      totpEnabled: Boolean(data.record.totpEnabled),
      totpSecret: data.record.totpSecret || undefined,
      totpPendingSecret: data.record.totpPendingSecret || undefined,
      totpEnrollment: data.record.totpEnrollment || undefined,
      passkeys: Array.isArray(data.record.passkeys) ? data.record.passkeys : [],
      pendingChallenge: data.record.pendingChallenge || undefined,
      secondaryEmail: data.record.secondaryEmail || undefined,
      secondaryEmailVerified: Boolean(data.record.secondaryEmailVerified),
      secondaryOtpHash: data.record.secondaryOtpHash || undefined,
      secondaryOtpExpiresAt: data.record.secondaryOtpExpiresAt || undefined,
      secondaryOtpSessionId: data.record.secondaryOtpSessionId || undefined,
      backupCodes: Array.isArray(data.record.backupCodes) ? data.record.backupCodes : [],
    };
    return { rec: merged, enforceMfa };
  }
  const fresh: UserMfaRecord = {
    totpEnabled: false,
    passkeys: [],
    secondaryEmailVerified: false,
  };

  return { rec: fresh, enforceMfa };
}

async function saveMfaRecord(orgId: string, email: string, userId: string, rec: UserMfaRecord) {
  const { url, secret } = getMfaControlPlane();
  if (!secret || !orgId || !email) throw new Error('MFA service unavailable.');
  const res = await fetch(`${url}/api/mail/v1/mfa`, {
    method: 'PUT',
    signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      orgId,
      email: email.toLowerCase(),
      userId, version: rec.version ?? 0,
      record: {
        lastTotpStep: rec.lastTotpStep ?? null,
        pendingEmail: rec.pendingEmail || null,
        totpEnabled: rec.totpEnabled,
        totpSecret: rec.totpSecret || null,
        totpPendingSecret: rec.totpPendingSecret || null,
        totpEnrollment: rec.totpEnrollment || null,
        passkeys: rec.passkeys,
        pendingChallenge: rec.pendingChallenge || null,
        secondaryEmail: rec.secondaryEmail || null,
        secondaryEmailVerified: rec.secondaryEmailVerified,
        secondaryOtpHash: rec.secondaryOtpHash || null,
        secondaryOtpExpiresAt: rec.secondaryOtpExpiresAt || null,
        secondaryOtpSessionId: rec.secondaryOtpSessionId || null,
        backupCodes: Array.isArray(rec.backupCodes) ? rec.backupCodes : [],
      },
    }),
  });
  if (!res.ok) {
    if (res.status === 409) throw new MfaConflictError();
    throw new Error('Failed to persist MFA configuration to control plane.');
  }
}

function codeHash(userId: string, code: string) {
  return 'v2:' + crypto.createHmac('sha256', getMfaControlPlane().secret).update(`${userId}:${code}`).digest('hex');
}

function matchesCode(hash: string, userId: string, code: string) {
  const expected = hash.startsWith('v2:') ? codeHash(userId, code)
    : crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getEnrolledMethods(rec: UserMfaRecord): string[] {
  const methods: string[] = [];
  if (rec.totpEnabled && rec.totpSecret) methods.push('totp');
  if (rec.passkeys.length > 0) methods.push('passkey');
  if (rec.secondaryEmailVerified && rec.secondaryEmail) methods.push('secondary_email');
  return methods;
}

function upgradeSessionIfPending(
  res: NextResponse,
  session: MailUserSession,
  rec: UserMfaRecord,
  userAgent: string | null | undefined
): NextResponse {
  const methods = getEnrolledMethods(rec);
  const upgraded: Omit<MailUserSession, 'exp'> = {
    jti: session.jti,
    iat: session.iat,
    userId: session.userId,
    email: session.email,
    role: session.role,
    orgId: session.orgId,
    ...(session.stalwartAccountId ? { stalwartAccountId: session.stalwartAccountId } : {}),
    ...(session.aliases ? { aliases: session.aliases } : {}),
    mfaPending: false,
    mfaVerified: true,
    factorVerified: true,
    uaHash: computeUaHash(userAgent),
  };
  const nextToken = createSessionToken(upgraded);
  const secure = process.env.NODE_ENV === 'production';
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: nextToken,
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE,
  });
  res.cookies.set({
    name: 'revletmail_mfa_trusted',
    value: createSessionToken({ ...upgraded, purpose: 'trusted-device', jti: crypto.randomUUID(), exp: Date.now() + 7 * 86400_000 }),
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 3600,
  });
  return res;
}

function generateTotpSecret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function verifyTotpCode(rec: UserMfaRecord, secret: string, code: string): boolean {
  const normalized = code.replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  const key = decodeBase32(secret);
  const nowStep = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -1; offset <= 1; offset++) {
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(nowStep + offset));
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const num =
      ((hmac[pos] & 0x7f) << 24) |
      ((hmac[pos + 1] & 0xff) << 16) |
      ((hmac[pos + 2] & 0xff) << 8) |
      (hmac[pos + 3] & 0xff);
    const expected = String(num % 1_000_000).padStart(6, '0');
    if (nowStep + offset > (rec.lastTotpStep ?? -1) && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) {
      rec.lastTotpStep = nowStep + offset;
      return true;
    }
  }
  return false;
}

class MfaConflictError extends Error {}

async function respondToMfa(handler: () => Promise<NextResponse>) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof MfaConflictError)
      return NextResponse.json({ ok: false, error: 'Security settings changed. Try again.' }, { status: 409 });
    return NextResponse.json({ ok: false, error: 'Security verification unavailable. Try again.' }, { status: 503 });
  }
}

export function GET(req: NextRequest) {
  return respondToMfa(() => getMfa(req));
}

export function POST(req: NextRequest) {
  return respondToMfa(() => postMfa(req));
}

async function getMfa(req: NextRequest) {
  const auth = requireSessionAllowPendingMfa(req);
  if (!auth.ok) return auth.response;

  const { rec, enforceMfa } = await loadMfaRecord(
    auth.session.orgId,
    auth.session.email,
    auth.session.userId
  );
  const enrolledMethods = getEnrolledMethods(rec);

  return NextResponse.json({
    ok: true,
    mfaPending: Boolean(auth.session.mfaPending && !auth.session.mfaVerified),
    mfaVerified: Boolean(auth.session.mfaVerified),
    enforceMfa: enforceMfa || false,
    hasEnrolledMfa: enrolledMethods.length > 0,
    enrolledMethods,
    mfa: {
      totpEnabled: rec.totpEnabled,
      passkeys: rec.passkeys.map(({ id, label, createdAt }) => ({ id, label, createdAt })),
      secondaryEmail: rec.secondaryEmail || '',
      secondaryEmailVerified: rec.secondaryEmailVerified,
      backupCodesRemaining: (rec.backupCodes || []).filter((c) => !c.usedAt).length,
    },
  });
}

async function postMfa(req: NextRequest) {
  const auth = requireSessionAllowPendingMfa(req);
  if (!auth.ok) return auth.response;

  const session = auth.session;
  const sessionId = session.jti;
  if (!sessionId) return NextResponse.json({ ok: false, error: 'Sign in again before verifying your mailbox.' }, { status: 401 });
  const { rec, enforceMfa } = await loadMfaRecord(session.orgId, session.email, session.userId);
  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  // Strictly separate pending sign-in verification, first-time mandatory enrollment,
  // and authenticated factor-management operations.
  const enrolledBefore = getEnrolledMethods(rec);
  const isFirstTimeSetup =
    (session.mfaPending || !session.mfaVerified) &&
    enforceMfa &&
    enrolledBefore.length === 0;
  const isFullyVerified = !session.mfaPending && Boolean(session.mfaVerified);

  const MANAGEMENT_ONLY_ACTIONS = new Set([
    'secondary_email_remove',
    'totp_disable',
    'backup_codes_generate',
    'passkey_remove',
  ]);
  const ENROLLMENT_ACTIONS = new Set([
    'totp_setup',
    'totp_enable',
    'passkey_register_options',
    'passkey_register_verify',
  ]);

  if (MANAGEMENT_ONLY_ACTIONS.has(action) && !isFullyVerified) {
    return NextResponse.json(
      { ok: false, error: 'Complete 2-Step Verification before managing security factors.' },
      { status: 403 }
    );
  }
  if (ENROLLMENT_ACTIONS.has(action) && !isFullyVerified && !isFirstTimeSetup) {
    return NextResponse.json(
      { ok: false, error: 'Verify an existing 2-Step Verification factor before enrolling a new method.' },
      { status: 403 }
    );
  }

  const changingEmail = action === 'secondary_email_send' && body.secondaryEmail &&
    String(body.secondaryEmail).trim().toLowerCase() !== rec.secondaryEmail;
  const enrollingEmail = action === 'secondary_email_verify' && (!rec.secondaryEmailVerified || Boolean(rec.pendingEmail && rec.pendingEmail !== rec.secondaryEmail));
  if (MANAGEMENT_ONLY_ACTIONS.has(action) || (enrolledBefore.length > 0 &&
      (ENROLLMENT_ACTIONS.has(action) || changingEmail || enrollingEmail))) {
    const challenge = requireStepUpMfa(req, session);
    if (challenge) return challenge;
  }
  if (!isFirstTimeSetup && enrolledBefore.length === 0 && (ENROLLMENT_ACTIONS.has(action) || changingEmail || enrollingEmail)) {
    const password = body.currentPassword;
    if (typeof password !== 'string' || !password || password.length > 1024) {
      return NextResponse.json({ ok: false, code: 'CONFIRM_PASSWORD', error: 'Confirm your password to enroll your first factor.' }, { status: 403 });
    }
    const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    const ipHash = hashKey(clientIp);
    const uidHash = hashKey(`${session.orgId}:${session.userId}`);
    if (isUpstashConfigured) {
      const limit = await enforceRateLimit({
        key: `password:acct:${uidHash}`,
        limit: 5,
        windowSec: 900,
        bucket: 'auth',
      });
      if (!limit.allowed) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
    } else {
      const limit = await checkRateLimit(`password:${session.orgId}:${session.userId}`, 5);
      if (!limit.allowed) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
    }
    const { url, secret } = getMfaControlPlane();
    const res = await fetch(`${url}/api/mail/v1/auth`, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: session.email, password }) });
    const data = res.ok ? await res.json() : null;
    if (data?.organization?.id !== session.orgId || data?.mailbox?.id !== session.userId)
      return NextResponse.json({ ok: false, error: 'Password verification failed.' }, { status: 403 });
  }
  const attemptKey = `mfa:${session.orgId}:${session.userId}`;
  const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
  const ipHash = hashKey(clientIp);
  const ipAttemptKey = `mfa:ip:${ipHash}`;
  const uidAttemptKey = `mfa:acct:${hashKey(attemptKey)}`;
  let windowEnd: number | undefined;
  if (['totp_enable', 'totp_disable', 'step_up_verify', 'secondary_email_verify', 'passkey_register_verify'].includes(action)) {
    if (isUpstashConfigured) {
      const ipLimit = await enforceRateLimit({ key: ipAttemptKey, limit: 10, windowSec: 900, bucket: 'auth' });
      if (!ipLimit.allowed) return NextResponse.json({ ok: false, error: 'Too many verification attempts from this IP.' }, { status: 429 });
      const limit = await enforceRateLimit({ key: uidAttemptKey, limit: 5, windowSec: 900, bucket: 'auth' });
      windowEnd = limit.resetAt;
      if (!limit.allowed) return NextResponse.json({ ok: false, error: 'Too many verification attempts.' }, { status: 429 });
    } else {
      const ipLimit = await checkRateLimit(ipAttemptKey, 10);
      if (!ipLimit.allowed) return NextResponse.json({ ok: false, error: 'Too many verification attempts from this IP.' }, { status: 429 });
      const limit = await checkRateLimit(attemptKey, 5);
      windowEnd = limit.windowEnd;
      if (!limit.allowed) return NextResponse.json({ ok: false, error: 'Too many verification attempts.' }, { status: 429 });
    }
  }
  async function saveVerification() {
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    if (windowEnd) await mailSecurityState({ action: 'clear-limit', key: attemptKey, maxRequests: 5, windowMs: 900000, windowEnd }).catch(() => {});
    await mailSecurityState({ action: 'clear-limit', key: ipAttemptKey, maxRequests: 10, windowMs: 900000, windowEnd }).catch(() => {});
  }

  if (action === 'totp_setup') {
    const secret = generateTotpSecret();
    rec.totpPendingSecret = secret;
    rec.totpEnrollment = { sessionId, expiresAt: Date.now() + 600_000 };
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const otpauthUri = `otpauth://totp/${encodeURIComponent(`RevletMail:${session.email}`)}?secret=${secret}&issuer=RevletMail&algorithm=SHA1&digits=6&period=30`;
    return NextResponse.json({ ok: true, secret, otpauthUri });
  }

  if (action === 'totp_enable') {
    const code = typeof body.code === 'string' ? body.code : '';
    if (!rec.totpPendingSecret || rec.totpEnrollment?.sessionId !== sessionId || rec.totpEnrollment.expiresAt <= Date.now() || !verifyTotpCode(rec, rec.totpPendingSecret, code)) {
      return NextResponse.json({ ok: false, error: 'Invalid 6-digit code.' }, { status: 400 });
    }
    rec.totpSecret = rec.totpPendingSecret;
    rec.totpPendingSecret = undefined;
    rec.totpEnrollment = undefined;
    rec.totpEnabled = true;
    await saveVerification();
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_TOTP_ENROLLED',
      target: session.email,
    });
    return upgradeSessionIfPending(NextResponse.json({ ok: true }), session, rec, req.headers.get('user-agent'));
  }

  if (action === 'totp_disable') {
    const remainingOtherFactors =
      rec.passkeys.length > 0 || (rec.secondaryEmailVerified && Boolean(rec.secondaryEmail));
    if (enforceMfa && !remainingOtherFactors) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your organization enforces MFA. Enroll another method before disabling Authenticator App.',
        },
        { status: 403 }
      );
    }
    rec.totpEnabled = false;
    rec.totpSecret = undefined;
    await saveVerification();
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_TOTP_DISABLED',
      target: session.email,
    });
    return NextResponse.json({ ok: true });
  }

  if (action === 'backup_codes_generate') {
    const enrolled = getEnrolledMethods(rec);
    if (enrolled.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'Enroll at least one MFA method before generating backup codes.' },
        { status: 400 }
      );
    }
    const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const plaintextCodes: string[] = [];
    const hashedCodes: Array<{ hash: string }> = [];
    for (let i = 0; i < 10; i++) {
      const bytes = crypto.randomBytes(8);
      let raw = '';
      for (let j = 0; j < 8; j++) {
        raw += CODE_CHARS[bytes[j] % CODE_CHARS.length];
      }
      const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
      plaintextCodes.push(formatted);
      const hash = codeHash(session.userId, raw);
      hashedCodes.push({ hash });
    }
    rec.backupCodes = hashedCodes;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_BACKUP_CODES_GENERATED',
      target: session.email,
    });
    return NextResponse.json({ ok: true, codes: plaintextCodes });
  }

  if (action === 'secondary_email_remove') {
    const remainingOtherFactors =
      rec.passkeys.length > 0 || (rec.totpEnabled && Boolean(rec.totpSecret));
    if (enforceMfa && !remainingOtherFactors) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your organization enforces MFA. Enroll another method before removing your recovery email.',
        },
        { status: 403 }
      );
    }
    rec.pendingEmail = undefined;
    rec.secondaryEmail = undefined;
    rec.secondaryEmailVerified = false;
    rec.secondaryOtpHash = undefined;
    rec.secondaryOtpSessionId = undefined;
    rec.secondaryOtpExpiresAt = undefined;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_register_options') {
    const challenge = crypto.randomBytes(32).toString('base64url');
    rec.pendingChallenge = { challenge, type: 'create', sessionId, expiresAt: Date.now() + 300_000 };
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const host = resolveExpectedRpId(req);
    return NextResponse.json({
      ok: true,
      challenge,
      excludeCredentials: rec.passkeys.map(({ id }) => ({ id, type: 'public-key' })),
      rp: { name: 'RevletMail', id: host === '127.0.0.1' ? 'localhost' : host },
      user: {
        id: Buffer.from(session.userId, 'utf8').toString('base64url'),
        name: session.email,
        displayName: session.email,
      },
    });
  }

  if (action === 'passkey_register_verify') {
    const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
    const clientDataJSON = typeof body.clientDataJSON === 'string' ? body.clientDataJSON : '';
    const attestationObject = String(body.attestationObject || '');
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Passkey';
    if (!rec.pendingChallenge || rec.pendingChallenge.type !== 'create' || rec.pendingChallenge.sessionId !== sessionId || rec.pendingChallenge.expiresAt < Date.now()) {
      return NextResponse.json({ ok: false, error: 'Passkey challenge expired.' }, { status: 400 });
    }
    const regCheck = await verifyPasskeyRegistration({
      req,
      expectedChallenge: rec.pendingChallenge.challenge,
      credentialId,
      clientDataJSON,
      attestationObject,
    });
    if (!regCheck.ok) {
      return NextResponse.json({ ok: false, error: regCheck.error }, { status: 400 });
    }
    rec.pendingChallenge = undefined;
    if (rec.passkeys.some(passkey => passkey.id === credentialId))
      return NextResponse.json({ ok: false, error: 'This passkey is already registered.' }, { status: 409 });
    rec.passkeys.push({
      id: credentialId,
      label,
      createdAt: new Date().toISOString(),
      coseKey: regCheck.coseKey,
      signCount: regCheck.signCount,
    });
    await saveVerification();
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_PASSKEY_ENROLLED',
      target: session.email,
    });
    return upgradeSessionIfPending(NextResponse.json({ ok: true }), session, rec, req.headers.get('user-agent'));
  }

  if (action === 'passkey_remove') {
    const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
    const nextPasskeys = rec.passkeys.filter((p) => p.id !== credentialId);
    const remainingOtherFactors =
      nextPasskeys.length > 0 ||
      (rec.totpEnabled && Boolean(rec.totpSecret)) ||
      (rec.secondaryEmailVerified && Boolean(rec.secondaryEmail));
    if (enforceMfa && !remainingOtherFactors) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your organization enforces MFA. Enroll another method before removing your last passkey.',
        },
        { status: 403 }
      );
    }
    rec.passkeys = nextPasskeys;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_assert_options') {
    if (rec.passkeys.length === 0) {
      return NextResponse.json({ ok: false, error: 'No passkeys registered.' }, { status: 400 });
    }
    const challenge = crypto.randomBytes(32).toString('base64url');
    rec.pendingChallenge = { challenge, type: 'get', sessionId, expiresAt: Date.now() + 300_000 };
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    return NextResponse.json({
      ok: true,
      challenge,
      rpId: resolveExpectedRpId(req),
      allowCredentials: rec.passkeys.map((p) => ({ id: p.id, type: 'public-key' })),
    });
  }

  if (action === 'secondary_email_send') {
    const requestedEmail =
      typeof body.secondaryEmail === 'string' && body.secondaryEmail.includes('@')
        ? body.secondaryEmail.trim().toLowerCase()
        : '';
    // Prevent a pending sign-in session from changing the recovery email address
    if (requestedEmail && requestedEmail !== rec.secondaryEmail && !isFullyVerified && !isFirstTimeSetup) {
      return NextResponse.json(
        { ok: false, error: 'Complete 2-Step Verification before changing your recovery email.' },
        { status: 403 }
      );
    }
    const targetEmail = requestedEmail || rec.secondaryEmail || '';
    if (!targetEmail || !targetEmail.includes('@')) {
      return NextResponse.json({ ok: false, error: 'Valid secondary email required.' }, { status: 400 });
    }
    const limit = await enforceRateLimit({ key: `mfa-send:acct:${hashKey(`${session.orgId}:${session.userId}`)}`, limit: 1, windowSec: 30, bucket: 'auth' });
    if (!limit.allowed) return NextResponse.json({ ok: false, error: 'Please wait before requesting another code.' }, { status: 429 });

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const { url, secret } = getMfaControlPlane();
    if (!secret) {
      return NextResponse.json(
        { ok: false, error: 'Email verification delivery service is not configured.' },
        { status: 503 }
      );
    }

    const sendRes = await fetch(`${url}/api/mail/v1/mfa`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        action: 'send_email_otp',
        orgId: session.orgId,
        email: session.email,
        targetEmail,
        userId: session.userId,
        code,
      }),
    }).catch(() => null);

    const receipt = await sendRes?.json().catch(() => null);
    if (!sendRes?.ok || receipt?.sent !== true) {
      return NextResponse.json(
        { ok: false, error: 'Could not deliver verification code. Please try again shortly.' },
        { status: 502 }
      );
    }

    // Only persist the new OTP hash after delivery is accepted so prior valid codes aren't clobbered on failure
    rec.pendingEmail = targetEmail;
    rec.secondaryOtpHash = codeHash(session.userId, code);
    rec.secondaryOtpExpiresAt = Date.now() + 600_000;
    rec.secondaryOtpSessionId = sessionId;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);

    return NextResponse.json({
      ok: true,
      sentTo: targetEmail,
    });
  }

  if (action === 'secondary_email_verify') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';

    if (rec.secondaryOtpSessionId !== sessionId || !rec.secondaryOtpHash || !rec.secondaryOtpExpiresAt || rec.secondaryOtpExpiresAt < Date.now() || !matchesCode(rec.secondaryOtpHash, session.userId, code)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid or expired email code.',
        },
        { status: 400 }
      );
    }
    rec.secondaryEmail = rec.pendingEmail || rec.secondaryEmail;
    rec.pendingEmail = undefined;
    rec.secondaryEmailVerified = true;
    rec.secondaryOtpHash = undefined;
    rec.secondaryOtpSessionId = undefined;
    await saveVerification();
    if (enrollingEmail) return upgradeSessionIfPending(NextResponse.json({ ok: true }), session, rec, req.headers.get('user-agent'));
    const stepUpToken = createStepUpToken(session, 'secondary_email');
    const res = upgradeSessionIfPending(NextResponse.json({ ok: true, stepUpToken }), session, rec, req.headers.get('user-agent'));
    res.cookies.set({
      name: STEPUP_COOKIE_NAME,
      value: stepUpToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return res;
  }

  if (action === 'step_up_verify') {
    const method = body.method as 'totp' | 'passkey' | 'secondary_email';
    if (method === 'totp') {
      if (!rec.totpEnabled || !rec.totpSecret || !verifyTotpCode(rec, rec.totpSecret, String(body.code || ''))) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Invalid authenticator code.',
          },
          { status: 400 }
        );
      }
    } else if (method === 'passkey') {
      if (!rec.pendingChallenge || rec.pendingChallenge.type !== 'get' || rec.pendingChallenge.sessionId !== sessionId || rec.pendingChallenge.expiresAt < Date.now()) {
        return NextResponse.json({ ok: false, error: 'Passkey challenge expired.' }, { status: 400 });
      }
      const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
      const matchedPasskey = rec.passkeys.find((p) => p.id === credentialId);
      if (!matchedPasskey) {
        return NextResponse.json({ ok: false, error: 'Unrecognized passkey credential.' }, { status: 400 });
      }
      const assertion = await verifyPasskeyAssertion({
        req,
        expectedChallenge: rec.pendingChallenge.challenge,
        passkey: matchedPasskey,
        clientDataJSON: String(body.clientDataJSON || ''),
        authenticatorData: String(body.authenticatorData || ''),
        signature: String(body.signature || ''),
      });
      if (!assertion.ok) {
        return NextResponse.json({ ok: false, error: assertion.error }, { status: 400 });
      }
      matchedPasskey.signCount = assertion.nextSignCount;
      rec.pendingChallenge = undefined;
    } else if (method === 'secondary_email') {
      const code = String(body.code || '').trim();

      if ((rec.pendingEmail && rec.pendingEmail !== rec.secondaryEmail) || !rec.secondaryEmailVerified || rec.secondaryOtpSessionId !== sessionId || !rec.secondaryOtpHash || !rec.secondaryOtpExpiresAt || rec.secondaryOtpExpiresAt < Date.now() || !matchesCode(rec.secondaryOtpHash, session.userId, code)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Invalid or expired email code.',
          },
          { status: 400 }
        );
      }
      rec.secondaryOtpHash = undefined;
      rec.secondaryOtpSessionId = undefined;
    } else if ((method as string) === 'backup_code') {
      const normalized = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

      const idx = (rec.backupCodes || []).findIndex((c) => !c.usedAt && matchesCode(c.hash, session.userId, normalized));
      if (idx === -1) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Invalid or already used backup code.',
          },
          { status: 400 }
        );
      }
      rec.backupCodes = (rec.backupCodes || []).map((c, i) =>
        i === idx ? { ...c, usedAt: new Date().toISOString() } : c
      );
    } else {
      return NextResponse.json({ ok: false, error: 'Unsupported MFA method.' }, { status: 400 });
    }

    await saveVerification();
    const stepUpToken = createStepUpToken(session, method);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_STEP_UP_VERIFIED',
      target: session.email,
      metadata: { method },
    });

    const res = upgradeSessionIfPending(NextResponse.json({ ok: true, stepUpToken }), session, rec, req.headers.get('user-agent'));
    res.cookies.set({
      name: STEPUP_COOKIE_NAME,
      value: stepUpToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return res;
  }

  return NextResponse.json({ ok: false, error: 'Unsupported action.' }, { status: 400 });
}
