import crypto from 'crypto';

export interface MailUserSession {
  userId: string;
  email: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  orgId: string;
  orgDomain: string;
  orgName: string;
  aliases: string[];
  orgUnitPath: string;
  isCatchAllTarget: boolean;
  identities: Array<{
    id: string;
    name: string;
    email: string;
    isPrimary: boolean;
    mayDelete: boolean;
  }>;
  exp: number;
}

export const SESSION_COOKIE_NAME = 'revlet_mail_session';
export const SESSION_COOKIE_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

function getMasterKey(): Buffer {
  const secret = (
    process.env.TOKEN_ENCRYPTION_SECRET ||
    process.env.REVLET_MAIL_INTERNAL_SECRET ||
    'fallback-revlet-mail-encryption-key-32b-min'
  ).trim();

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

  const exp = payload.exp || Date.now() + SESSION_COOKIE_MAX_AGE * 1000;
  const sessionData: MailUserSession = {
    ...payload,
    exp,
  };

  const plaintext = Buffer.from(JSON.stringify(sessionData), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
}

/**
 * Decrypts and validates an encrypted session token.
 * Returns null if token is malformed, tampered with, or expired.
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

    return session;
  } catch {
    return null;
  }
}
