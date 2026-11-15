import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { createStepUpToken, STEPUP_COOKIE_NAME } from '@/lib/session';
import { emitSiemAuditEvent } from '@/lib/governance-engine';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

interface UserMfaRecord {
  totpEnabled: boolean;
  totpSecret?: string;
  totpPendingSecret?: string;
  passkeys: Array<{ id: string; label: string; createdAt: string }>;
  pendingChallenge?: { challenge: string; type: 'create' | 'get'; expiresAt: number };
  secondaryEmail?: string;
  secondaryEmailVerified: boolean;
  secondaryOtpHash?: string;
  secondaryOtpExpiresAt?: number;
}

const mfaStore = new Map<string, UserMfaRecord>();

function getMfaRecord(userId: string): UserMfaRecord {
  const existing = mfaStore.get(userId);
  if (existing) return existing;
  const fresh: UserMfaRecord = {
    totpEnabled: false,
    passkeys: [],
    secondaryEmailVerified: false,
  };
  mfaStore.set(userId, fresh);
  return fresh;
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
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;

  const rec = getMfaRecord(auth.session.userId);
  return NextResponse.json({
    ok: true,
    mfa: {
      totpEnabled: rec.totpEnabled,
      passkeys: rec.passkeys,
      secondaryEmail: rec.secondaryEmail || '',
      secondaryEmailVerified: rec.secondaryEmailVerified,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;

  const session = auth.session;
  const rec = getMfaRecord(session.userId);
  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'totp_setup') {
    const secret = generateTotpSecret();
    rec.totpPendingSecret = secret;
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
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_TOTP_ENROLLED',
      target: session.email,
    });
    return NextResponse.json({ ok: true });
  }

  if (action === 'totp_disable') {
    const code = typeof body.code === 'string' ? body.code : '';
    if (rec.totpSecret && !verifyTotpCode(rec.totpSecret, code)) {
      return NextResponse.json({ ok: false, error: 'Invalid 6-digit code.' }, { status: 400 });
    }
    rec.totpEnabled = false;
    rec.totpSecret = undefined;
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_register_options') {
    const challenge = crypto.randomBytes(32).toString('base64url');
    rec.pendingChallenge = { challenge, type: 'create', expiresAt: Date.now() + 300_000 };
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
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Passkey';
    if (!rec.pendingChallenge || rec.pendingChallenge.type !== 'create' || rec.pendingChallenge.expiresAt < Date.now()) {
      return NextResponse.json({ ok: false, error: 'Passkey challenge expired.' }, { status: 400 });
    }
    const clientData = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8'));
    if (clientData.type !== 'webauthn.create' || clientData.challenge !== rec.pendingChallenge.challenge) {
      return NextResponse.json({ ok: false, error: 'Passkey challenge mismatch.' }, { status: 400 });
    }
    rec.pendingChallenge = undefined;
    rec.passkeys.push({ id: credentialId, label, createdAt: new Date().toISOString() });
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_PASSKEY_ENROLLED',
      target: session.email,
    });
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_remove') {
    const credentialId = typeof body.credentialId === 'string' ? body.credentialId : '';
    rec.passkeys = rec.passkeys.filter((p) => p.id !== credentialId);
    return NextResponse.json({ ok: true });
  }

  if (action === 'passkey_assert_options') {
    if (rec.passkeys.length === 0) {
      return NextResponse.json({ ok: false, error: 'No passkeys registered.' }, { status: 400 });
    }
    const challenge = crypto.randomBytes(32).toString('base64url');
    rec.pendingChallenge = { challenge, type: 'get', expiresAt: Date.now() + 300_000 };
    return NextResponse.json({
      ok: true,
      challenge,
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
    return NextResponse.json({
      ok: true,
      sentTo: targetEmail,
      devNotice: 'Verification code generated',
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
    const stepUpToken = createStepUpToken(session.userId, 'secondary_email');
    const res = NextResponse.json({ ok: true, stepUpToken });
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
      const clientData = JSON.parse(Buffer.from(String(body.clientDataJSON || ''), 'base64url').toString('utf8'));
      if (clientData.type !== 'webauthn.get' || clientData.challenge !== rec.pendingChallenge.challenge) {
        return NextResponse.json({ ok: false, error: 'Passkey assertion mismatch.' }, { status: 400 });
      }
      rec.pendingChallenge = undefined;
    } else if (method === 'secondary_email') {
      const code = String(body.code || '').trim();
      const hash = crypto.createHash('sha256').update(`${session.userId}:${code}`).digest('hex');
      if (!rec.secondaryEmailVerified || !rec.secondaryOtpHash || !rec.secondaryOtpExpiresAt || rec.secondaryOtpExpiresAt < Date.now() || hash !== rec.secondaryOtpHash) {
        return NextResponse.json({ ok: false, error: 'Invalid or expired email code.' }, { status: 400 });
      }
      rec.secondaryOtpHash = undefined;
    } else {
      return NextResponse.json({ ok: false, error: 'Unsupported MFA method.' }, { status: 400 });
    }

    const stepUpToken = createStepUpToken(session.userId, method);
    await emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: session.email,
      action: 'MFA_STEP_UP_VERIFIED',
      target: session.email,
      metadata: { method },
    });

    const res = NextResponse.json({ ok: true, stepUpToken });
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
