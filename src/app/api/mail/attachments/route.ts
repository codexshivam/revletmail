import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import {
  buildJmapBlobUrl,
  getJmapSessionMetadata,
  getStalwartConfig,
  resolveStalwartAccountId,
  stalwartFetch,
} from '@/lib/mail-server-client';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB
const SAFE_INLINE_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._\-\s]/g, '_').trim().slice(0, 120) || 'attachment';
}

export async function POST(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Missing file in upload' }, { status: 400 });
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { ok: false, error: 'Attachment exceeds 25 MB limit' },
        { status: 413 }
      );
    }

    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json(
        { ok: false, error: 'Could not resolve mail account for upload' },
        { status: 404 }
      );
    }

    const { authHeader } = getStalwartConfig();
    let uploadTemplate: string | undefined;
    try {
      const jmapSession = await getJmapSessionMetadata();
      uploadTemplate = jmapSession?.uploadUrl;
    } catch {
      // Fall back to standard Stalwart JMAP upload path
    }

    const uploadUrl = buildJmapBlobUrl(uploadTemplate, `/jmap/upload/${encodeURIComponent(accountId)}/`, {
      accountId,
    });

    const buffer = Buffer.from(await file.arrayBuffer());
    const contentType = file.type || 'application/octet-stream';

    const res = await stalwartFetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': contentType,
      },
      body: buffer,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return NextResponse.json(
        { ok: false, error: `Stalwart upload failed (${res.status}): ${errText || res.statusText}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    if (!data?.blobId) {
      return NextResponse.json(
        { ok: false, error: 'Stalwart did not return a blobId' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      attachment: {
        blobId: String(data.blobId),
        name: file.name || 'attachment',
        type: contentType,
        size: Number(data.size ?? file.size),
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Attachment upload failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const blobId = (searchParams.get('blobId') || '').trim();
  const name = sanitizeDownloadFilename(searchParams.get('name') || 'attachment');
  const type = (searchParams.get('type') || 'application/octet-stream').trim();
  const inlineRequested = searchParams.get('inline') === '1';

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
      // Fall back to standard Stalwart JMAP download path
    }

    const downloadUrl = buildJmapBlobUrl(
      downloadTemplate,
      `/jmap/download/${encodeURIComponent(accountId)}/${encodeURIComponent(blobId)}/${encodeURIComponent(name)}`,
      { accountId, blobId, name, type }
    );

    const res = await stalwartFetch(downloadUrl, {
      method: 'GET',
      headers: { Authorization: authHeader },
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Failed to fetch blob (${res.status})` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    const allowInline = inlineRequested && SAFE_INLINE_IMAGE_TYPES.has(type.toLowerCase());
    const responseType = allowInline ? type : 'application/octet-stream';

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': responseType,
        'Content-Disposition': `${allowInline ? 'inline' : 'attachment'}; filename="${name}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to download attachment' },
      { status: 500 }
    );
  }
}
