import { NextRequest, NextResponse } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import {
  buildJmapBlobUrl,
  getJmapSessionMetadata,
  getStalwartConfig,
  getMailboxMessageBlob,
  resolveStalwartAccountIdForSession,
  stalwartFetch,
} from '@/lib/mail-server-client';

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const blobId = (searchParams.get('blobId') || '').trim();
  const messageId = searchParams.get('messageId') || '';
  const download = searchParams.get('download') === '1';
  const filename =
    (searchParams.get('filename') || 'message.eml').replace(/[^a-zA-Z0-9._\- ]/g, '_').slice(0, 100) ||
    'message.eml';

  if (!blobId || blobId === '.' || blobId === '..' || !/^[a-zA-Z0-9._:-]{1,256}$/.test(blobId)) {
    return NextResponse.json({ ok: false, error: 'Invalid blobId' }, { status: 400 });
  }

  try {
    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!await getMailboxMessageBlob(accountId, messageId, blobId, 'message')) {
      return NextResponse.json({ ok: false, error: 'Message not found.' }, { status: 404 });
    }

    const { authHeader } = getStalwartConfig();
    let downloadTemplate: string | undefined;
    try {
      const jmapSession = await getJmapSessionMetadata();
      downloadTemplate = jmapSession?.downloadUrl;
    } catch {
      // fallback
    }

    const downloadUrl = buildJmapBlobUrl(
      downloadTemplate,
      `/jmap/download/${encodeURIComponent(accountId)}/${encodeURIComponent(blobId)}/${encodeURIComponent(filename)}`,
      { accountId, blobId, name: filename, type: 'message/rfc822' }
    );

    const res = await stalwartFetch(downloadUrl, {
      method: 'GET',
      headers: { Authorization: authHeader },
      timeoutMs: 90_000, signal: req.signal,
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Failed to fetch raw message (${res.status})` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    if (!res.body) return NextResponse.json({ ok: false, error: 'Message body unavailable.' }, { status: 502 });

    if (download) {
      return new NextResponse(res.body, {
        status: 200,
        headers: {
          'Content-Type': 'message/rfc822',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      });
    }

    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let raw = '';
    if (reader) {
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 2 * 1024 * 1024) {
            await reader.cancel();
            return NextResponse.json({ ok: false, error: 'Message exceeds preview limit. Download the original instead.' }, { status: 413 });
          }
          raw += decoder.decode(chunk.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
      raw += decoder.decode();
    }
    return NextResponse.json({ ok: true, raw }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Failed to retrieve raw message' },
      { status: 500 }
    );
  }
}
