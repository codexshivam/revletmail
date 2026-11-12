import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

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
  '/manifest.json',
  '/sw.js',
  '/favicon.ico',
  '/favicon.svg',
  '/meet',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/webhooks',
  '/api/health',
  '/api/meet',
];

export function middleware(request: NextRequest) {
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

  const sessionCookie = request.cookies.get('revlet_mail_session')?.value;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // If entering root '/' of mail.revlet.me:
  // Redirect directly to /mail if authenticated, or /login if not authenticated
  if (pathname === '/') {
    if (sessionCookie) {
      return NextResponse.redirect(new URL('/mail', request.url));
    } else {
      return NextResponse.redirect(new URL('/login', request.url));
    }
  }

  // If on login page and already authenticated, redirect to /mail
  if (pathname === '/login' && sessionCookie) {
    return NextResponse.redirect(new URL('/mail', request.url));
  }

  // If on a protected app page and not authenticated, redirect to login
  if (!isPublic && !sessionCookie) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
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
