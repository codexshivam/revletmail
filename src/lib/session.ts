import crypto from 'crypto';

export interface SharedMailboxAccess {
  id: string;
  displayName: string;
  email: string;
  accessLevel: 'FULL_ACCESS' | 'SEND_AS' | 'READ_ONLY';
}

export interface MailUserSession {
  purpose?: 'session' | 'trusted-device';
  userId: string;
  email: string;
  displayName?: string;
  orgId: string;
  orgName?: string;
  orgDomain?: string;
  orgUnitPath?: string;
  role?: 'ORG_ADMIN' | 'SECURITY_ADMIN' | 'COMPLIANCE_ADMIN' | 'HELP_DESK_ADMIN' | 'MEMBER' | string;
  jti?: string;
  uaHash?: string;
  iat?: number;
  exp: number;
  mfaPending?: boolean;
  mfaVerified?: boolean;
  factorVerified?: boolean;
  stalwartAccountId?: string;
  sharedMailboxes?: SharedMailboxAccess[];
  aliases?: string[];
  allowUserSelfMigration?: boolean;
}

/**
 * Computes a hashed fingerprint of the User-Agent string for client-context binding.
 * Normalizes whitespace and truncates to 16 hex chars to avoid over-fitting.
 */
export function computeUaHash(userAgent: string | null | undefined): string | undefined {
  if (!userAgent || typeof userAgent !== 'string') return undefined;
  const normalized = userAgent.trim().replace(/\s+/g, ' ').toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export const STEPUP_COOKIE_NAME = 'revlet_mail_stepup';

export function createStepUpToken(session: MailUserSession, method: string, ttlSeconds = 600): string {
  const payload = JSON.stringify({
    uid: session.userId,
    org: session.orgId,
    sid: session.jti,
    method,
    exp: Date.now() + ttlSeconds * 1000,
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getMasterKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStepUpToken(token: string | undefined | null, session: MailUserSession): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  try {
    const expectedSig = crypto.createHmac('sha256', getMasterKey()).update(parts[0]).digest('base64url');
    const a = Buffer.from(parts[1], 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return Boolean(session.jti) && decoded?.sid === session.jti && decoded?.org === session.orgId && decoded?.uid === session.userId && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export const LEGACY_SESSION_COOKIE_NAME = 'revlet_mail_session';
export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === 'production' ? '__Host-revlet_mail_session' : LEGACY_SESSION_COOKIE_NAME;
export const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 days sliding TTL in seconds
export const SESSION_ABSOLUTE_MAX_AGE = 90 * 24 * 60 * 60; // 90 days absolute lifetime in seconds
export const SESSION_REFRESH_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // Refresh when < 15 days remain

export function computeSlidingSessionExp(
  session: MailUserSession,
  now = Date.now()
): number | null {
  if (session.mfaPending) return null;
  const iat = typeof session.iat === 'number' ? session.iat : now;
  const absoluteCap = iat + SESSION_ABSOLUTE_MAX_AGE * 1000;
  if (now >= absoluteCap) return null;
  if (session.exp - now > SESSION_REFRESH_THRESHOLD_MS) return null;
  const nextExp = Math.min(now + SESSION_COOKIE_MAX_AGE * 1000, absoluteCap);
  return nextExp > session.exp ? nextExp : null;
}

export function getSessionCookieValue(cookies: { get(name: string): { value: string } | undefined }): string | undefined {
  return cookies.get(SESSION_COOKIE_NAME)?.value || cookies.get(LEGACY_SESSION_COOKIE_NAME)?.value;
}

function getMasterKey(): Buffer {
  const secret = (process.env.TOKEN_ENCRYPTION_SECRET || '').trim();
  if (!secret) {
    throw new Error('TOKEN_ENCRYPTION_SECRET environment variable is not configured.');
  }

  // If secret is 64-char hex string (32 bytes), parse directly; otherwise hash with sha256
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, 'hex');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypts a MailUserSession payload using AES-256-GCM.
 * Generates a tamper-evident string format: iv.authTag.ciphertext (all hex-encoded).
 */
export function createSessionToken(
  payload: Omit<MailUserSession, 'exp'> & { exp?: number }
): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const now = Date.now();
  const exp = payload.mfaPending ? Math.min(payload.exp ?? Infinity, now + 600_000) : payload.exp ?? now + SESSION_COOKIE_MAX_AGE * 1000;
  // Data minimization: only include essential auth claims in the session cookie.
  // Aliases, shared mailboxes, identities, and org metadata are fetched on demand
  // from /api/auth/me or JMAP instead of being stored in every cookie.
  const sessionData: MailUserSession = {
    purpose: payload.purpose ?? 'session',
    userId: payload.userId,
    email: payload.email,
    orgId: payload.orgId,
    role: payload.role,
    stalwartAccountId: payload.stalwartAccountId,
    jti: payload.jti || crypto.randomUUID(),
    ...(payload.uaHash ? { uaHash: payload.uaHash } : {}),
    iat: payload.iat || now,
    exp,
    mfaPending: payload.mfaPending,
    mfaVerified: payload.mfaVerified,
    ...(payload.factorVerified !== undefined ? { factorVerified: payload.factorVerified } : {}),
  };

  const plaintext = Buffer.from(JSON.stringify(sessionData), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
}

/**
 * Decrypts and validates an encrypted session token.
 * Returns null if token is malformed, tampered with, expired, or issued for another purpose.
 */
export function verifySessionToken(token: string, purpose: MailUserSession['purpose'] = 'session', expectedUaHash?: string): MailUserSession | null {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) return null;

  try {
    const key = getMasterKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(dataHex, 'hex');

    if (iv.length !== 12 || authTag.length !== 16) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const session = JSON.parse(decrypted.toString('utf8')) as MailUserSession;

    if (!session || typeof session.exp !== 'number') return null;
    const now = Date.now();
    if (now >= session.exp) return null;
    if (
      session.purpose === 'session' &&
      !session.mfaPending &&
      typeof session.iat === 'number' &&
      now - session.iat > SESSION_ABSOLUTE_MAX_AGE * 1000
    ) {
      return null;
    }
    if (session.purpose !== purpose) return null;
    // Client-context binding: reject if session was bound to a different UA.
    if (session.uaHash && expectedUaHash && session.uaHash !== expectedUaHash) return null;

    return session;
  } catch {
    return null;
  }
}
