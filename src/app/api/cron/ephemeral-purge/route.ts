import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
function verifyCronSecret(req: NextRequest): boolean {
  const allowedSecrets = [
    (process.env.CRON_SECRET || '').trim(),
    (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim(),
  ].filter(Boolean);
  if (allowedSecrets.length === 0) return false;

  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const provided = match[1].trim();
  const a = Buffer.from(provided, 'utf8');

  for (const expected of allowedSecrets) {
    try {
      const b = Buffer.from(expected, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    } catch {
      // Continue checking next secret
    }
  }
  return false;
}

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized: Valid CRON_SECRET bearer token required.' },
      { status: 401 }
    );
  }

  try {
    const secret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
    if (!secret) return NextResponse.json({ ok: false, error: 'Purge service unavailable.' }, { status: 503 });
    const controlPlane = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
    const response = await fetch(`${controlPlane}/api/mail/v1/purge-expired?mode=ephemeral`, {
      method: 'POST', headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store',
      signal: AbortSignal.timeout(55000),
    });
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ ok: false, error: 'The live retention job could not be verified.' }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  return POST(req);
}

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
