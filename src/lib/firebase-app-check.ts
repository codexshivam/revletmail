import crypto from 'crypto';

const DEFAULT_PROJECT_NUMBER = '759307383400';
const DEFAULT_ALLOWED_APP_IDS = [
  '1:759307383400:android:ffc8465ae3f420fc8f81dd',
  '1:759307383400:ios:83a391b84c7438a48f81dd',
];
const JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const JWKS_TTL_MS = 60 * 60 * 1000;

interface JwkKey extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function fetchJwks(forceRefresh = false): Promise<JwkKey[]> {
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const res = await fetch(JWKS_URL, {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error('Could not fetch App Check signing keys.');
  }
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: Date.now() + JWKS_TTL_MS };
  return keys;
}

function getAllowedAppIds(): Set<string> {
  const envRaw = (process.env.FIREBASE_APP_CHECK_ALLOWED_APP_IDS || '').trim();
  if (!envRaw) return new Set(DEFAULT_ALLOWED_APP_IDS);
  return new Set(
    envRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export async function verifyFirebaseAppCheckToken(
  token: string | null | undefined
): Promise<{ ok: true; appId: string } | { ok: false; error: string }> {
  if (!token || typeof token !== 'string' || token.length > 4096) {
    return { ok: false, error: 'Missing App Check token.' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'Malformed App Check token.' };
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson(headerSeg);
  const payload = decodeBase64UrlJson(payloadSeg);
  if (!header || !payload) {
    return { ok: false, error: 'Invalid App Check token encoding.' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, error: 'Unsupported App Check token algorithm.' };
  }

  const projectNumber = (process.env.FIREBASE_PROJECT_NUMBER || DEFAULT_PROJECT_NUMBER).trim();
  const expectedIssuer = `https://firebaseappcheck.googleapis.com/${projectNumber}`;
  const expectedAudience = `projects/${projectNumber}`;

  if (payload.iss !== expectedIssuer) {
    return { ok: false, error: 'App Check issuer mismatch.' };
  }

  const aud = Array.isArray(payload.aud)
    ? payload.aud.map(String)
    : typeof payload.aud === 'string'
    ? [payload.aud]
    : [];
  if (!aud.includes(expectedAudience)) {
    return { ok: false, error: 'App Check audience mismatch.' };
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub || !getAllowedAppIds().has(sub)) {
    return { ok: false, error: 'Unrecognized Revlet Mail mobile app.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  if (exp <= nowSec || iat > nowSec + 60) {
    return { ok: false, error: 'App Check token expired.' };
  }

  try {
    let keys = await fetchJwks(false);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await fetchJwks(true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) {
      return { ok: false, error: 'App Check signing key not found.' };
    }

    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signingInput = Buffer.from(`${headerSeg}.${payloadSeg}`, 'utf8');
    const signature = Buffer.from(sigSeg, 'base64url');
    const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
    if (!verified) {
      return { ok: false, error: 'Invalid App Check signature.' };
    }

    return { ok: true, appId: sub };
  } catch {
    return { ok: false, error: 'Security verification failed. Try again.' };
  }
}
