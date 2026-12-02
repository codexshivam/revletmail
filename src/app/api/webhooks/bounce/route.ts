import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

function verifyWebhookSecret(req: NextRequest): boolean {
  const expected = (
    process.env.BOUNCE_WEBHOOK_SECRET ||
    ''
  ).trim();
  if (!expected) return false;
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = (
    match?.[1] ||
    req.headers.get('x-webhook-secret') ||
    ''
  ).trim();
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!verifyWebhookSecret(req)) return NextResponse.json({ ok: false, error: 'Unauthorized webhook caller.' }, { status: 401 });
  const controlPlane = process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me';
  const limit = 512 * 1024;
  if (Number(req.headers.get('content-length')) > limit) return NextResponse.json({ ok: false }, { status: 413 });
  if (!req.body) return NextResponse.json({ ok: false }, { status: 400 });
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        await reader.cancel().catch(() => {});
        return NextResponse.json({ ok: false }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid webhook body.' }, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  const body = Buffer.concat(chunks, bytes);
  const response = await fetch(new URL('/api/mail/v1/sns-bounce', controlPlane), {
    method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': req.headers.get('content-type') || 'text/plain' },
  }).catch(() => null);
  if (!response) return NextResponse.json({ ok: false, error: 'Bounce processing unavailable.' }, { status: 502 });
  return new NextResponse(response.body, { status: response.status, headers: { 'Content-Type': 'application/json' } });
}
