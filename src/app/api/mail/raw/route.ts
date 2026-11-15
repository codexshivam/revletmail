import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import {
  buildJmapBlobUrl,
  getJmapSessionMetadata,
  getStalwartConfig,
  resolveStalwartAccountId,
} from '@/lib/mail-server-client';

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const blobId = (searchParams.get('blobId') || '').trim();
  const download = searchParams.get('download') === '1';
  const filename =
    (searchParams.get('filename') || 'message.eml').replace(/[^a-zA-Z0-9._\-\s]/g, '_').slice(0, 100) ||
    'message.eml';

  if (!blobId || !/^[a-zA-Z0-9._:-]{1,256}$/.test(blobId)) {
    return NextResponse.json({ ok: false, error: 'Invalid blobId' }, { status: 400 });
  }

  try {
    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Account not found' }, { status: 404 });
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

    const res = await fetch(downloadUrl, {
      method: 'GET',
      headers: { Authorization: authHeader },
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Failed to fetch raw message (${res.status})` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    const rawText = await res.text();
    if (download) {
      return new NextResponse(rawText, {
        status: 200,
        headers: {
          'Content-Type': 'message/rfc822; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return NextResponse.json({ ok: true, raw: rawText });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to retrieve raw message' },
      { status: 500 }
    );
  }
}
