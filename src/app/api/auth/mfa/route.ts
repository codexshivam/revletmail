import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireSessionAllowPendingMfa } from '@/lib/route-auth';
import {
  createSessionToken,
  createStepUpToken,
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
  totpEnabled: boolean;
  totpSecret?: string;
  totpPendingSecret?: string;
  passkeys: StoredPasskey[];
  pendingChallenge?: { challenge: string; type: 'create' | 'get'; expiresAt: number };
  secondaryEmail?: string;
  secondaryEmailVerified: boolean;
  secondaryOtpHash?: string;
  secondaryOtpExpiresAt?: number;
  backupCodes?: Array<{ hash: string; usedAt?: string }>;
}

const mfaStore = new Map<string, UserMfaRecord>();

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
  const cached = mfaStore.get(userId);
  const { url, secret } = getMfaControlPlane();
  let enforceMfa = false;
  if (secret && orgId && email) {
    try {
      const qs = new URLSearchParams({ orgId, email: email.toLowerCase() });
      const res = await fetch(`${url}/api/mail/v1/mfa?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${secret}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        enforceMfa = Boolean(data?.enforceMfa);
        if (data?.record) {
          const merged: UserMfaRecord = {
            totpEnabled: Boolean(data.record.totpEnabled),
            totpSecret: data.record.totpSecret || undefined,
            totpPendingSecret: data.record.totpPendingSecret || undefined,
            passkeys: Array.isArray(data.record.passkeys) ? data.record.passkeys : [],
            pendingChallenge: data.record.pendingChallenge || undefined,
            secondaryEmail: data.record.secondaryEmail || undefined,
            secondaryEmailVerified: Boolean(data.record.secondaryEmailVerified),
            secondaryOtpHash: data.record.secondaryOtpHash || undefined,
            secondaryOtpExpiresAt: data.record.secondaryOtpExpiresAt || undefined,
            backupCodes: Array.isArray(data.record.backupCodes) ? data.record.backupCodes : [],
          };
          mfaStore.set(userId, merged);
          return { rec: merged, enforceMfa };
        }
      }
    } catch {
      // fallback to local cache
    }
  }
  if (cached) return { rec: cached, enforceMfa };
  const fresh: UserMfaRecord = {
    totpEnabled: false,
    passkeys: [],
    secondaryEmailVerified: false,
  };
  mfaStore.set(userId, fresh);
  return { rec: fresh, enforceMfa };
}

async function saveMfaRecord(orgId: string, email: string, userId: string, rec: UserMfaRecord) {
  mfaStore.set(userId, rec);
  const { url, secret } = getMfaControlPlane();
  if (!secret || !orgId || !email) return;
  try {
    await fetch(`${url}/api/mail/v1/mfa`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        orgId,
        email: email.toLowerCase(),
        record: {
          totpEnabled: rec.totpEnabled,
          totpSecret: rec.totpSecret || null,
          totpPendingSecret: rec.totpPendingSecret || null,
          passkeys: rec.passkeys,
          pendingChallenge: rec.pendingChallenge || null,
          secondaryEmail: rec.secondaryEmail || null,
          secondaryEmailVerified: rec.secondaryEmailVerified,
          secondaryOtpHash: rec.secondaryOtpHash || null,
          secondaryOtpExpiresAt: rec.secondaryOtpExpiresAt || null,
          backupCodes: Array.isArray(rec.backupCodes) ? rec.backupCodes : [],
        },
      }),
    });
  } catch {
    // non-fatal
  }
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
  rec: UserMfaRecord
): NextResponse {
  const methods = getEnrolledMethods(rec);
  const upgraded: Omit<MailUserSession, 'exp'> = {
    userId: session.userId,
    email: session.email,
    displayName: session.displayName,
    firstName: session.firstName,
    lastName: session.lastName,
    role: session.role,
    orgId: session.orgId,
    orgDomain: session.orgDomain,
    orgName: session.orgName,
    aliases: session.aliases,
    sharedMailboxes: session.sharedMailboxes,
    orgUnitPath: session.orgUnitPath,
    isCatchAllTarget: session.isCatchAllTarget,
    enforceMfa: session.enforceMfa,
    enrolledMethods: methods,
    mfaPending: false,
    mfaVerified: true,
    ...(session.stalwartAccountId ? { stalwartAccountId: session.stalwartAccountId } : {}),
    identities: session.identities,
  };
  const nextToken = createSessionToken(upgraded);
  const isHttps =
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://');
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: nextToken,
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE,
  });
  res.cookies.set({
    name: 'revletmail_mfa_trusted',
    value: nextToken,
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 3600,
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

function verifyTotpCode(secret: string, code: string): boolean {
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
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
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
    enforceMfa: enforceMfa || Boolean(auth.session.enforceMfa),
    hasEnrolledMfa: enrolledMethods.length > 0,
    enrolledMethods,
    mfa: {
      totpEnabled: rec.totpEnabled,
      passkeys: rec.passkeys,
      secondaryEmail: rec.secondaryEmail || '',
      secondaryEmailVerified: rec.secondaryEmailVerified,
      backupCodesRemaining: (rec.backupCodes || []).filter((c) => !c.usedAt).length,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = requireSessionAllowPendingMfa(req);
  if (!auth.ok) return auth.response;

  const session = auth.session;
  const { rec, enforceMfa } = await loadMfaRecord(session.orgId, session.email, session.userId);
  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'totp_setup') {
    const secret = generateTotpSecret();
    rec.totpPendingSecret = secret;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const otpauthUri = `otpauth://totp/${encodeURIComponent(`RevletMail:${session.email}`)}?secret=${secret}&issuer=RevletMail&algorithm=SHA1&digits=6&period=30`;
    return NextResponse.json({ ok: true, secret, otpauthUri });
  }

  if (action === 'totp_enable') {
    const code = typeof body.code === 'string' ? body.code : '';
    if (!rec.totpPendingSecret || !verifyTotpCode(rec.totpPendingSecret, code)) {
      return NextResponse.json({ ok: false, error: 'Invalid 6-digit code.' }, { status: 400 });
    }
    rec.totpSecret = rec.totpPendingSecret;
    rec.totpPendingSecret = undefined;
    rec.totpEnabled = true;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_TOTP_ENROLLED',
      target: session.email,
    });
    return upgradeSessionIfPending(NextResponse.json({ ok: true }), session, rec);
  }

  if (action === 'totp_disable') {
    const remainingOtherFactors =
      rec.passkeys.length > 0 || (rec.secondaryEmailVerified && Boolean(rec.secondaryEmail));
    if ((enforceMfa || session.enforceMfa) && !remainingOtherFactors) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your organization enforces MFA. Enroll another method before disabling Authenticator App.',
        },
        { status: 403 }
      );
    }
    const code = typeof body.code === 'string' ? body.code : '';
    if (rec.totpSecret && !verifyTotpCode(rec.totpSecret, code)) {
      return NextResponse.json({ ok: false, error: 'Invalid 6-digit code.' }, { status: 400 });
    }
    rec.totpEnabled = false;
    rec.totpSecret = undefined;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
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
      const hash = crypto
        .createHash('sha256')
        .update(`${session.userId}:${raw}`)
        .digest('hex');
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
    if ((enforceMfa || session.enforceMfa) && !remainingOtherFactors) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your organization enforces MFA. Enroll another method before removing your recovery email.',
        },
        { status: 403 }
      );
    }
    rec.secondaryEmail = undefined;
    rec.secondaryEmailVerified = false;
    rec.secondaryOtpHash = undefined;
    rec.secondaryOtpExpiresAt = undefined;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_register_options') {
    const challenge = crypto.randomBytes(32).toString('base64url');
    rec.pendingChallenge = { challenge, type: 'create', expiresAt: Date.now() + 300_000 };
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const host = req.nextUrl.hostname || 'mail.revlet.me';
    return NextResponse.json({
      ok: true,
      challenge,
      rp: { name: 'RevletMail', id: host === '127.0.0.1' ? 'localhost' : host },
      user: {
        id: Buffer.from(session.userId, 'utf8').toString('base64url'),
        name: session.email,
        displayName: session.displayName,
      },
    });
  }

  if (action === 'passkey_register_verify') {
    const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
    const clientDataJSON = typeof body.clientDataJSON === 'string' ? body.clientDataJSON : '';
    const publicKeySpki = typeof body.publicKey === 'string' ? body.publicKey : '';
    const publicKeyAlgorithm = typeof body.publicKeyAlgorithm === 'number' ? body.publicKeyAlgorithm : -7;
    const authenticatorData = typeof body.authenticatorData === 'string' ? body.authenticatorData : undefined;
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Passkey';
    if (!rec.pendingChallenge || rec.pendingChallenge.type !== 'create' || rec.pendingChallenge.expiresAt < Date.now()) {
      return NextResponse.json({ ok: false, error: 'Passkey challenge expired.' }, { status: 400 });
    }
    const regCheck = verifyPasskeyRegistration({
      req,
      expectedChallenge: rec.pendingChallenge.challenge,
      credentialId,
      clientDataJSON,
      publicKeySpki,
      publicKeyAlgorithm,
      authenticatorData,
    });
    if (!regCheck.ok) {
      return NextResponse.json({ ok: false, error: regCheck.error }, { status: 400 });
    }
    rec.pendingChallenge = undefined;
    rec.passkeys.push({
      id: credentialId,
      label,
      createdAt: new Date().toISOString(),
      publicKeySpki,
      publicKeyAlgorithm,
      signCount: regCheck.signCount,
    });
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_PASSKEY_ENROLLED',
      target: session.email,
    });
    return upgradeSessionIfPending(NextResponse.json({ ok: true }), session, rec);
  }

  if (action === 'passkey_remove') {
    const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
    const nextPasskeys = rec.passkeys.filter((p) => p.id !== credentialId);
    const remainingOtherFactors =
      nextPasskeys.length > 0 ||
      (rec.totpEnabled && Boolean(rec.totpSecret)) ||
      (rec.secondaryEmailVerified && Boolean(rec.secondaryEmail));
    if ((enforceMfa || session.enforceMfa) && !remainingOtherFactors) {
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
    rec.pendingChallenge = { challenge, type: 'get', expiresAt: Date.now() + 300_000 };
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    return NextResponse.json({
      ok: true,
      challenge,
      rpId: resolveExpectedRpId(req),
      allowCredentials: rec.passkeys.map((p) => ({ id: p.id, type: 'public-key' })),
    });
  }

  if (action === 'secondary_email_send') {
    const targetEmail =
      typeof body.secondaryEmail === 'string' && body.secondaryEmail.includes('@')
        ? body.secondaryEmail.trim().toLowerCase()
        : rec.secondaryEmail || '';
    if (!targetEmail || !targetEmail.includes('@')) {
      return NextResponse.json({ ok: false, error: 'Valid secondary email required.' }, { status: 400 });
    }
    if (targetEmail !== rec.secondaryEmail) {
      rec.secondaryEmail = targetEmail;
      rec.secondaryEmailVerified = false;
    }
    const code = String(crypto.randomInt(100000, 999999));
    rec.secondaryOtpHash = crypto.createHash('sha256').update(`${session.userId}:${code}`).digest('hex');
    rec.secondaryOtpExpiresAt = Date.now() + 600_000;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);

    const { url, secret } = getMfaControlPlane();
    if (secret) {
      await fetch(`${url}/api/mail/v1/mfa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          action: 'send_email_otp',
          orgId: session.orgId,
          email: session.email,
          targetEmail,
          code,
        }),
      }).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      sentTo: targetEmail,
    });
  }

  if (action === 'secondary_email_verify') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const hash = crypto.createHash('sha256').update(`${session.userId}:${code}`).digest('hex');
    if (!rec.secondaryOtpHash || !rec.secondaryOtpExpiresAt || rec.secondaryOtpExpiresAt < Date.now() || hash !== rec.secondaryOtpHash) {
      return NextResponse.json({ ok: false, error: 'Invalid or expired email code.' }, { status: 400 });
    }
    rec.secondaryEmailVerified = true;
    rec.secondaryOtpHash = undefined;
    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const stepUpToken = createStepUpToken(session.userId, 'secondary_email');
    const res = upgradeSessionIfPending(NextResponse.json({ ok: true, stepUpToken }), session, rec);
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
      if (!rec.totpEnabled || !rec.totpSecret || !verifyTotpCode(rec.totpSecret, String(body.code || ''))) {
        return NextResponse.json({ ok: false, error: 'Invalid authenticator code.' }, { status: 400 });
      }
    } else if (method === 'passkey') {
      if (!rec.pendingChallenge || rec.pendingChallenge.type !== 'get' || rec.pendingChallenge.expiresAt < Date.now()) {
        return NextResponse.json({ ok: false, error: 'Passkey challenge expired.' }, { status: 400 });
      }
      const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
      const matchedPasskey = rec.passkeys.find((p) => p.id === credentialId);
      if (!matchedPasskey) {
        return NextResponse.json({ ok: false, error: 'Unrecognized passkey credential.' }, { status: 400 });
      }
      const assertion = verifyPasskeyAssertion({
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
      const hash = crypto.createHash('sha256').update(`${session.userId}:${code}`).digest('hex');
      if (!rec.secondaryEmailVerified || !rec.secondaryOtpHash || !rec.secondaryOtpExpiresAt || rec.secondaryOtpExpiresAt < Date.now() || hash !== rec.secondaryOtpHash) {
        return NextResponse.json({ ok: false, error: 'Invalid or expired email code.' }, { status: 400 });
      }
      rec.secondaryOtpHash = undefined;
    } else if ((method as string) === 'backup_code') {
      const normalized = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const hash = crypto.createHash('sha256').update(`${session.userId}:${normalized}`).digest('hex');
      const idx = (rec.backupCodes || []).findIndex((c) => !c.usedAt && c.hash === hash);
      if (idx === -1) {
        return NextResponse.json({ ok: false, error: 'Invalid or already used backup code.' }, { status: 400 });
      }
      rec.backupCodes = (rec.backupCodes || []).map((c, i) =>
        i === idx ? { ...c, usedAt: new Date().toISOString() } : c
      );
    } else {
      return NextResponse.json({ ok: false, error: 'Unsupported MFA method.' }, { status: 400 });
    }

    await saveMfaRecord(session.orgId, session.email, session.userId, rec);
    const stepUpToken = createStepUpToken(session.userId, method);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_STEP_UP_VERIFIED',
      target: session.email,
      metadata: { method },
    });

    const res = upgradeSessionIfPending(NextResponse.json({ ok: true, stepUpToken }), session, rec);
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
