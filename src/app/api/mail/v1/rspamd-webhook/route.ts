import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit, hashKey, isUpstashConfigured } from '@/lib/cache/upstash';

const MAX_BODY_BYTES = 512 * 1024;

function verifyRspamdSecret(req: NextRequest): boolean {
  const expected = (process.env.RSPAMD_HOOK_SECRET || '').trim();
  if (!expected) return false;

  // Accept secret via Bearer header or custom header.
  const authHeader = req.headers.get('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided =
    (bearerMatch?.[1] ||
      req.headers.get('x-rspamd-secret') ||
      req.headers.get('x-stalwart-mta-hook-secret') ||
      '').trim();

  if (!provided) return false;

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeHeaderValue(value: string | null): string {
  if (!value) return '';
  // Strip CR/LF to prevent header injection.
  return value.replace(/[\r\n]/g, '').trim();
}

export async function POST(req: NextRequest) {
  if (!verifyRspamdSecret(req)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized webhook caller.' }, { status: 401 });
  }

  // Rate limit by source IP to protect against webhook flooding.
  const clientIp = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
  const ipHash = hashKey(clientIp);
  if (isUpstashConfigured) {
    const limit = await enforceRateLimit({ key: `rspamd:ip:${ipHash}`, limit: 100, windowSec: 60, bucket: 'webhook' });
    if (!limit.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many webhook requests.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
      );
    }
  }

  const contentLength = req.headers.get('content-length');
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  if (!req.body) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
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

  if (!bytes) return NextResponse.json({ ok: false, error: 'Missing webhook body.' }, { status: 400 });
  const body = Buffer.concat(chunks, bytes);

  // Forward sanitized headers to control plane (no CR/LF injection).
  const upstreamSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();
  if (!upstreamSecret) return NextResponse.json({ ok: false, error: 'Rspamd forwarding unavailable.' }, { status: 503 });
  const sanitizedHeaders: Record<string, string> = { Authorization: `Bearer ${upstreamSecret}` };
  const contentType = sanitizeHeaderValue(req.headers.get('content-type'));
  if (contentType) sanitizedHeaders['Content-Type'] = contentType;
  const spamAction = sanitizeHeaderValue(req.headers.get('x-spam-action'));
  if (spamAction) sanitizedHeaders['X-Spam-Action'] = spamAction;
  const spamScore = sanitizeHeaderValue(req.headers.get('x-spam-score'));
  if (spamScore) sanitizedHeaders['X-Spam-Score'] = spamScore;

  const controlPlane = process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me';
  const response = await fetch(`${controlPlane.replace(/\/$/, '')}/api/mail/v1/rspamd-webhook`, {
    method: 'POST',
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: sanitizedHeaders,
  }).catch(() => null);

  if (!response) {
    return NextResponse.json({ ok: false, error: 'Rspamd webhook processing unavailable.' }, { status: 502 });
  }

  return new NextResponse(response.body, {
    status: response.status,
    headers: { 'Content-Type': 'application/json' },
  });
}
