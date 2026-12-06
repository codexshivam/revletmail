import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit, hashKey, isUpstashConfigured } from '@/lib/cache/upstash';
import { requireSession, requireStepUpMfa } from '@/lib/route-auth';
import { checkRateLimit } from '@/lib/rate-limit';

async function handle(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  try {
    if (req.method !== 'GET') {
      const challenge = requireStepUpMfa(req, session);
      if (challenge) return challenge;
      const limit = isUpstashConfigured
        ? await enforceRateLimit({
            key: `devices:${req.method}:${hashKey(`${session.orgId}:${session.userId}`)}`,
            limit: 10,
            windowSec: 900,
            bucket: 'auth',
          })
        : await checkRateLimit('devices:' + req.method + ':' + session.orgId + ':' + session.userId, 10);
      if (!limit.allowed) return NextResponse.json({ error: 'Too many attempts' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } });
    }
    const label = req.method === 'POST' ? (await req.json().catch(() => null))?.label : undefined;
    if (req.method === 'POST' && typeof label !== 'string') return NextResponse.json({ error: 'Invalid device label' }, { status: 400 });
    const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
    if (!secret) return NextResponse.json({ error: 'Device service unavailable' }, { status: 503 });
    const url = new URL('/api/mail/v1/app-passwords', process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
    url.searchParams.set('orgId', session.orgId);
    url.searchParams.set('userId', session.userId);
    for (const key of ['id', 'all']) {
      const value = req.nextUrl.searchParams.get(key);
      if (value) url.searchParams.set(key, value);
    }
    const res = await fetch(url, { method: req.method, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json',
        Authorization: 'Bearer ' + secret },
      body: req.method === 'POST' ? JSON.stringify({ label }) : undefined });
    return NextResponse.json(await res.json(), { status: res.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Device service unavailable' }, { status: 503 });
  }
}
export { handle as GET, handle as POST, handle as DELETE };
