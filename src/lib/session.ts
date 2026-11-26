import crypto from 'crypto';

export interface SharedMailboxAccess {
  id: string;
  displayName: string;
  email: string;
  accessLevel: 'FULL_ACCESS' | 'SEND_AS' | 'READ_ONLY';
}

export interface MailUserSession {
  userId: string;
  email: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  role?: 'ORG_ADMIN' | 'SECURITY_ADMIN' | 'COMPLIANCE_ADMIN' | 'HELP_DESK_ADMIN' | 'MEMBER' | string;
  orgId: string;
  orgDomain: string;
  orgName: string;
  aliases: string[];
  sharedMailboxes?: SharedMailboxAccess[];
  orgUnitPath: string;
  isCatchAllTarget: boolean;
  mfaPending?: boolean;
  mfaVerified?: boolean;
  enforceMfa?: boolean;
  enrolledMethods?: string[];
  stalwartAccountId?: string;
  identities: Array<{
    id: string;
    name: string;
    email: string;
    isPrimary: boolean;
    mayDelete: boolean;
  }>;
  jti?: string;
  iat?: number;
  exp: number;
}

export const STEPUP_COOKIE_NAME = 'revlet_mail_stepup';

export function createStepUpToken(userId: string, method: string, ttlSeconds = 600): string {
  const payload = JSON.stringify({
    uid: userId,
    method,
    exp: Date.now() + ttlSeconds * 1000,
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getMasterKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStepUpToken(token: string | undefined | null, expectedUserId: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  try {
    const expectedSig = crypto.createHmac('sha256', getMasterKey()).update(parts[0]).digest('base64url');
    const a = Buffer.from(parts[1], 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return decoded?.uid === expectedUserId && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export const SESSION_COOKIE_NAME = 'revlet_mail_session';
export const SESSION_COOKIE_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

// Bounded in-memory revocation lists for logout and password-change invalidation.
// Note: In multi-instance deployments, back this with Redis / shared control-plane state.
const MAX_REVOKED_ENTRIES = 10_000;
const revokedJtis = new Map<string, number>();
const userRevokedBefore = new Map<string, number>();

function pruneRevokedEntries(now: number) {
  if (revokedJtis.size > MAX_REVOKED_ENTRIES) {
    for (const [jti, exp] of revokedJtis.entries()) {
      if (exp <= now || revokedJtis.size > MAX_REVOKED_ENTRIES) {
        revokedJtis.delete(jti);
      }
    }
  }
  if (userRevokedBefore.size > MAX_REVOKED_ENTRIES) {
    const oldestKey = userRevokedBefore.keys().next().value;
    if (oldestKey) userRevokedBefore.delete(oldestKey);
  }
}

export function revokeSession(jti: string | undefined, exp: number): void {
  if (!jti) return;
  const now = Date.now();
  pruneRevokedEntries(now);
  revokedJtis.set(jti, exp);
}

export function revokeAllUserSessions(userId: string | undefined): void {
  if (!userId) return;
  const now = Date.now();
  pruneRevokedEntries(now);
  userRevokedBefore.set(userId, now);
}

function isSessionRevoked(session: MailUserSession): boolean {
  const now = Date.now();
  if (session.jti) {
    const exp = revokedJtis.get(session.jti);
    if (typeof exp === 'number') {
      if (exp > now) return true;
      revokedJtis.delete(session.jti);
    }
  }
  if (session.userId) {
    const revokedBefore = userRevokedBefore.get(session.userId);
    if (typeof revokedBefore === 'number') {
      const issuedAt = typeof session.iat === 'number' ? session.iat : 0;
      if (issuedAt <= revokedBefore) return true;
    }
  }
  return false;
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
  const exp = payload.exp || now + SESSION_COOKIE_MAX_AGE * 1000;
  const sessionData: MailUserSession = {
    ...payload,
    jti: payload.jti || crypto.randomUUID(),
    iat: payload.iat || now,
    exp,
  };

  const plaintext = Buffer.from(JSON.stringify(sessionData), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
}

/**
 * Decrypts and validates an encrypted session token.
 * Returns null if token is malformed, tampered with, expired, or revoked.
 */
export function verifySessionToken(token: string): MailUserSession | null {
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
    if (Date.now() > session.exp) return null;
    if (isSessionRevoked(session)) return null;

    return session;
  } catch {
    return null;
  }
}
