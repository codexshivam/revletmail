import zlib from 'zlib';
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
const SERVER_COMPRESSION_ENABLED =
  (process.env.REVLET_ATTACHMENT_COMPRESSION_ENABLED ?? 'true').toLowerCase() !== 'false';
const SERVER_ZIP_MIN_BYTES = Math.max(
  65536,
  Number.parseInt(process.env.REVLET_FILE_ZIP_MIN_BYTES || '524288', 10) || 524288
);
const SERVER_COMPRESSIBLE_TEXT_EXT = new Set([
  'csv', 'tsv', 'json', 'xml', 'log', 'txt', 'sql', 'html', 'htm', 'md', 'yaml', 'yml',
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buf(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function packSingleFileZipServer(fileName: string, raw: Buffer): Buffer | null {
  const deflated = zlib.deflateRawSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
  const nameBuf = Buffer.from(fileName, 'utf8');
  const checksum = crc32Buf(raw);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0x0800, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0x5421, 12);
  localHeader.writeUInt32LE(checksum, 14);
  localHeader.writeUInt32LE(deflated.length, 18);
  localHeader.writeUInt32LE(raw.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0x0800, 8);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0x5421, 14);
  centralHeader.writeUInt32LE(checksum, 16);
  centralHeader.writeUInt32LE(deflated.length, 20);
  centralHeader.writeUInt32LE(raw.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const centralOffset = localHeader.length + deflated.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  const zipBuf = Buffer.concat([localHeader, deflated, centralHeader, eocd]);
  return zipBuf.length < raw.length * 0.65 ? zipBuf : null;
}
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

    let buffer: Buffer = Buffer.from(await file.arrayBuffer());
    const originalSize = buffer.length;
    let contentType = file.type || 'application/octet-stream';
    let finalName = file.name || 'attachment';

    // Server-side lossless ZIP compression fallback for large raw text/data uploads
    if (SERVER_COMPRESSION_ENABLED && buffer.length >= SERVER_ZIP_MIN_BYTES) {
      const ext = (finalName.split('.').pop() || '').toLowerCase();
      if (SERVER_COMPRESSIBLE_TEXT_EXT.has(ext) || contentType.startsWith('text/')) {
        const zipped = packSingleFileZipServer(finalName, buffer);
        if (zipped) {
          buffer = zipped;
          contentType = 'application/zip';
          finalName = `${finalName}.zip`;
        }
      }
    }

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

    const storedSize = Number(data.size ?? buffer.length);
    return NextResponse.json({
      ok: true,
      attachment: {
        blobId: String(data.blobId),
        name: finalName,
        type: contentType,
        size: storedSize,
      },
      compression: {
        originalSize,
        storedSize,
        savedPercent:
          originalSize > storedSize ? Math.round(((originalSize - storedSize) / originalSize) * 100) : 0,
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
