import { mailSecurityState } from './lib/mail-security-state';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === 'production' ? '__Host-revlet_mail_session' : 'revlet_mail_session';
const LEGACY_SESSION_COOKIE_NAME = 'revlet_mail_session';

function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https:`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https:",
    "img-src 'self' https: data: blob: cid:",
    "font-src 'self' data: https:",
    "connect-src 'self' https: wss:",
    "frame-src 'self' blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

const BLOCKED_PATTERNS = [
  /^\/\.env/i,
  /^\/\.git/i,
  /^\/\.svn/i,
  /^\/\.hg/i,
  /^\/\.aws/i,
  /^\/\.ssh/i,
  /^\/\.DS_Store/i,
  /\.(env|key|pem|crt|cer|p12|pfx|bak|config|conf|sql|sqlite|db|log|yml|yaml|ini|sh|bash)$/i,
  /(wp-admin|wp-login|xmlrpc|phpmyadmin|phpinfo|eval-stdin|solr|actuator|cgi-bin)/i,
];

const PUBLIC_PATHS = [
  '/login',
  '/.well-known/autoconfig/mail/config-v1.1.xml',
  '/robots.txt',
  '/sitemap.xml',
  '/opengraph-image',
  '/twitter-image',
  '/llms.txt',
  '/llms-full.txt',
  '/manifest.json',
  '/sw.js',
  '/favicon.ico',
  '/favicon.svg',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/mfa',
  '/api/agent/v1/openapi.json',
  '/api/webhooks',
  '/api/cron',
];

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

async function getEdgeMasterKey(): Promise<CryptoKey | null> {
  const secret = (process.env.TOKEN_ENCRYPTION_SECRET || '').trim();
  if (!secret) return null;

  let rawKey: Uint8Array;
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    const parsed = hexToBytes(secret);
    if (!parsed) return null;
    rawKey = parsed;
  } else {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(secret)
    );
    rawKey = new Uint8Array(digest);
  }

  return globalThis.crypto.subtle.importKey(
    'raw',
    rawKey as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
}

async function computeUaHashEdge(userAgent: string | null | undefined): Promise<string | undefined> {
  if (!userAgent || typeof userAgent !== 'string') return undefined;
  const normalized = userAgent.trim().replace(/\s+/g, ' ').toLowerCase();
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 16);
}

async function verifySessionTokenEdge(
  req: NextRequest,
  token: string | undefined
): Promise<{ valid: boolean; role?: string; mfaPending?: boolean; mfaVerified?: boolean; factorVerified?: boolean; orgId: string; userId: string; jti: string; iat: number } | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [ivHex, tagHex, dataHex] = parts;
  const iv = hexToBytes(ivHex);
  const tag = hexToBytes(tagHex);
  const data = hexToBytes(dataHex);
  if (!iv || !tag || !data || iv.length !== 12 || tag.length !== 16) {
    return null;
  }

  try {
    const key = await getEdgeMasterKey();
    if (!key) return null;

    // Web Crypto AES-GCM expects ciphertext || authTag
    const combined = new Uint8Array(data.length + tag.length);
    combined.set(data, 0);
    combined.set(tag, data.length);

    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      combined as unknown as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
      orgId: string; userId: string; jti: string; iat: number; factorVerified?: boolean; purpose?: string;
      exp?: number; role?: string; mfaPending?: boolean; mfaVerified?: boolean; uaHash?: string;
    };
    if (!parsed || parsed.purpose !== 'session' || typeof parsed.exp !== 'number' || Date.now() >= parsed.exp) {
      return null;
    }
    // Client-context binding: reject if session was bound to a different UA.
    const expectedUaHash = await computeUaHashEdge(req.headers.get('user-agent'));
    if (parsed.uaHash && expectedUaHash && parsed.uaHash !== expectedUaHash) return null;

    return {
      ...parsed,
      valid: true,
      role: parsed.role,
      mfaPending: Boolean(parsed.mfaPending),
      mfaVerified: Boolean(parsed.mfaVerified),
    };
  } catch {
    return null;
  }
}

const sessionChecks = new Map<string, { expires: number; result: Promise<{ active: boolean; enforceMfa: boolean }> }>();

function checkSession(claims: { orgId: string; userId: string; jti: string; iat: number }) {
  const key = JSON.stringify([claims.orgId, claims.userId, claims.jti, claims.iat]);
  const cached = sessionChecks.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;
  if (sessionChecks.size >= 4096) sessionChecks.delete(sessionChecks.keys().next().value!);
  const result = mailSecurityState({ action: 'check', orgId: claims.orgId, userId: claims.userId, jti: claims.jti, iat: claims.iat })
    .catch(error => {
      if (sessionChecks.get(key)?.result === result) sessionChecks.delete(key);
      throw error;
    });
  sessionChecks.set(key, { expires: Date.now() + 15_000, result });
  return result;
}

async function handleRequest(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Prevent Directory Traversal
  if (pathname.includes('..') || pathname.includes('%2e%2e')) {
    return new NextResponse('Access Denied: Malformed Path', { status: 400 });
  }

  // 2. Block scanning probes and secret leaks
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(pathname)) {
      return new NextResponse('Forbidden: Access strictly prohibited.', {
        status: 403,
        headers: {
          'Content-Type': 'text/plain',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  }

  // Resolve public host/origin safely behind AWS Amplify / CloudFront reverse proxy
  const publicBaseUrl = new URL(process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.NODE_ENV === 'production' ? 'https://mail.revlet.me' : request.nextUrl.origin)).origin;

  // 2.5. CSRF Origin check on state-changing browser API requests
  const isRspamdWebhook = pathname === '/api/mail/v1/rspamd-webhook' && request.method === 'POST';
  // These endpoints use bearer tokens, API keys, internal HMAC signatures, or PKCE and never accept browser cookies.
  const protocolEndpoint =
    ['/api/mcp', '/api/oauth/register', '/api/oauth/token'].includes(pathname) ||
    pathname.startsWith('/api/agent/v1/');
  const isStateChanging =
    request.method !== 'GET' &&
    request.method !== 'HEAD' &&
    request.method !== 'OPTIONS';
  if (
    isStateChanging &&
    !isRspamdWebhook &&
    !protocolEndpoint &&
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/webhooks') &&
    !pathname.startsWith('/api/cron')
  ) {
    const origin = request.headers.get('origin');
    if (origin !== publicBaseUrl) return NextResponse.json({ ok: false, error: 'Same-origin request required.' }, { status: 403 });
  }

  const sessionCookie =
    request.cookies.get(SESSION_COOKIE_NAME)?.value ||
    request.cookies.get(LEGACY_SESSION_COOKIE_NAME)?.value;
  const isPublic = protocolEndpoint || isRspamdWebhook || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isProtected =
    !isPublic &&
    (pathname === '/oauth/authorize' || pathname === '/' ||
      pathname === '/mail' ||
      pathname.startsWith('/mail/') ||
      pathname.startsWith('/api/'));

  let verified = sessionCookie ? await verifySessionTokenEdge(request, sessionCookie) : null;

  if (verified && (isProtected || ['/login', '/api/auth/me', '/api/auth/mfa'].includes(pathname))) {
    try {
      const live = await checkSession(verified);
      if (!live.active || (live.enforceMfa && !verified.factorVerified && !verified.mfaPending)) {
        const response = pathname === '/login' ? NextResponse.next() : pathname.startsWith('/api/')
          ? NextResponse.json({ ok: false, error: 'Sign in again.' }, { status: 401 })
          : NextResponse.redirect(new URL('/login', publicBaseUrl));
        response.cookies.delete(SESSION_COOKIE_NAME);
        response.cookies.delete(LEGACY_SESSION_COOKIE_NAME);
        return response;
      }
    } catch {
      if (pathname === '/login') return NextResponse.next();
      return pathname.startsWith('/api/')
        ? NextResponse.json({ ok: false, error: 'Session verification unavailable.' }, { status: 503 })
        : new NextResponse('Mail sign-in is temporarily unavailable. Please reload shortly.', { status: 503, headers: { 'Retry-After': '15' } });
    }
  }
  const mfaIncomplete = Boolean(verified?.valid && verified.mfaPending && !verified.mfaVerified);

  const sanitizeReturnPath = (raw: string | null): string => {
    if (!raw) return '/mail/inbox';
    const trimmed = raw.trim();
    if (/[\x00-\x1f\x7f]/.test(raw) || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.startsWith('/login')) {
      return '/mail/inbox';
    }
    return trimmed;
  };

  // If on login page and already holding a cryptographically valid, MFA-satisfied session, redirect to validated destination or /mail/inbox
  if (pathname === '/login' && verified?.valid && !mfaIncomplete) {
    const dest = sanitizeReturnPath(request.nextUrl.searchParams.get('next'));
    return NextResponse.redirect(new URL(dest, publicBaseUrl));
  }

  // Enforce MFA verification before accessing any protected page or mail API
  if (isProtected && mfaIncomplete) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          ok: false,
          code: 'MFA_REQUIRED',
          error: 'Multi-factor authentication verification is required.',
        },
        { status: 403, headers: { 'X-Robots-Tag': 'noindex, nofollow' } }
      );
    }
    const nextPath = sanitizeReturnPath(`${pathname}${request.nextUrl.search}`);
    const loginUrl = new URL('/login', publicBaseUrl);
    loginUrl.searchParams.set('mfa', '1');
    loginUrl.searchParams.set('next', nextPath);
    const res = NextResponse.redirect(loginUrl);
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return res;
  }

  // If on a protected route without a valid session, deny API calls with 401 or redirect pages to /login preserving return path
  // Unknown paths fall through to Next.js so src/app/not-found.tsx returns a real HTTP 404.
  if (isProtected && !verified?.valid) {
    if (pathname.startsWith('/api/')) {
      const res = NextResponse.json(
        { ok: false, error: 'Unauthorized: Valid session required.' },
        { status: 401, headers: { 'X-Robots-Tag': 'noindex, nofollow' } }
      );
      if (sessionCookie) {
        res.cookies.delete(SESSION_COOKIE_NAME);
        res.cookies.delete(LEGACY_SESSION_COOKIE_NAME);
      }
      return res;
    }
    const nextPath = sanitizeReturnPath(`${pathname}${request.nextUrl.search}`);
    const loginUrl = new URL('/login', publicBaseUrl);
    if (pathname !== '/' && nextPath !== '/mail/inbox') {
      loginUrl.searchParams.set('next', nextPath);
    }
    const res = NextResponse.redirect(loginUrl);
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (sessionCookie) {
      res.cookies.delete(SESSION_COOKIE_NAME);
      res.cookies.delete(LEGACY_SESSION_COOKIE_NAME);
    }
    return res;
  }

  const isHtmlRequest = !pathname.startsWith('/api/');
  const requestHeaders = new Headers(request.headers);
  let cspHeader: string | undefined;
  if (isHtmlRequest) {
    const nonce = globalThis.crypto.randomUUID().replace(/-/g, '');
    cspHeader = buildCsp(nonce);
    requestHeaders.set('x-csp-nonce', nonce);
    requestHeaders.set('Content-Security-Policy', cspHeader);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (cspHeader) {
    response.headers.set('Content-Security-Policy', cspHeader);
  }
  if (isProtected || pathname.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  } else if (pathname === '/login' && request.nextUrl.search) {
    response.headers.set('X-Robots-Tag', 'noindex, follow');
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const response = await handleRequest(request);
  if (!['/robots.txt', '/sitemap.xml'].includes(request.nextUrl.pathname)) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  }
  return response;
}

export const config = {
  matcher: [
    '/api/:path*',
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, favicon.svg, manifest.json, sw.js
     * - public static files with extensions (e.g. svg, png, jpg, json, js)
     */
    '/((?!_next/static|_next/image|favicon.ico|favicon.svg|favicon-.*\\.png|banner.svg|manifest.json|sw.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|json|js)$).*)',
  ],
};
