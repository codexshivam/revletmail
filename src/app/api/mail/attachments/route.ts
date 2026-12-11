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

import {
  MAX_ATTACHMENT_BYTES,
  signAttachmentMeta,
  verifyAttachmentMeta,
} from '@/lib/mail-submission';

const SAFE_INLINE_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'application/pdf',
]);

function safeDecodeFilename(raw: string): string {
  try {
    return safeFilename(decodeURIComponent(raw));
  } catch {
    return safeFilename(raw);
  }
}

function safeFilename(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').trim().slice(0, 200) || 'attachment';
}

function inlineImageType(bytes: Uint8Array): string | undefined {
  const ascii = (offset: number, end: number) => String.fromCharCode(...bytes.slice(offset, end));
  if (bytes[0] === 137 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (/^%PDF-[12]\.\d/.test(ascii(0, 8))) return 'application/pdf';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
}

// Magic-byte based file type detection for server-side validation.
const MAGIC_BYTE_RULES: Array<{ mime: string; check: (b: Uint8Array) => boolean }> = [
  { mime: 'image/png', check: (b) => b.length >= 8 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71 && b[4] === 13 && b[5] === 10 && b[6] === 26 && b[7] === 10 },
  { mime: 'image/jpeg', check: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', check: (b) => b.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...b.slice(0, 6))) },
  { mime: 'image/webp', check: (b) => b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' },
  { mime: 'application/pdf', check: (b) => b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-' },
  { mime: 'application/zip', check: (b) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
  { mime: 'application/msword', check: (b) => b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', check: (b) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
];

const DANGEROUS_DECLARED_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/x-msdownload',
  'application/x-executable',
  'application/x-sh',
]);

const ZIP_CONTAINER_MIME_PREFIXES = [
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.',
  'application/vnd.oasis.opendocument.',
];

function isZipContainerCompatible(declaredMime: string): boolean {
  const lower = declaredMime.toLowerCase();
  return ZIP_CONTAINER_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function normalizeTextPrefix(prefix: Uint8Array): string {
  let start = 0;
  if (prefix.length >= 3 && prefix[0] === 0xef && prefix[1] === 0xbb && prefix[2] === 0xbf) {
    start = 3; // Strip UTF-8 BOM
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(prefix.subarray(start)).trimStart().toLowerCase();
}

const DANGEROUS_MAGIC_BYTES: Array<{ name: string; check: (b: Uint8Array, text: string) => boolean }> = [
  { name: 'PE/Windows executable (MZ)', check: (b) => b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a },
  { name: 'ELF executable', check: (b) => b.length >= 4 && b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46 },
  { name: 'Mach-O executable', check: (b) => b.length >= 4 && ((b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && b[3] === 0xbe) || (b[0] === 0xcf && b[1] === 0xfa && b[2] === 0xed && b[3] === 0xfe)) },
  { name: 'HTML document', check: (_b, t) => t.startsWith('<!doctype html') || t.startsWith('<html') },
  { name: 'SVG document', check: (_b, t) => t.startsWith('<svg') || (t.startsWith('<?xml') && t.includes('<svg')) },
  { name: 'Script source', check: (_b, t) => t.startsWith('<script') || t.startsWith('<?php') || t.startsWith('#!/') },
];

function detectMimeFromMagicBytes(prefix: Uint8Array): string | undefined {
  for (const rule of MAGIC_BYTE_RULES) {
    if (rule.check(prefix)) return rule.mime;
  }
  return undefined;
}

function isDangerousFileType(prefix: Uint8Array): boolean {
  const text = normalizeTextPrefix(prefix);
  return DANGEROUS_MAGIC_BYTES.some((rule) => rule.check(prefix, text));
}

async function readStreamPrefix(body: ReadableStream<Uint8Array>, length: number): Promise<{ prefix: Uint8Array; body: ReadableStream<Uint8Array> }> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  const prefix = new Uint8Array(length);
  let written = 0;
  let sourceDone = false;
  while (written < length) {
    const next = await reader.read().catch(error => {
      sourceDone = true;
      reader.releaseLock();
      throw error;
    });
    if (next.done) {
      sourceDone = true;
      reader.releaseLock();
      break;
    }
    chunks.push(next.value);
    const head = next.value.subarray(0, length - written);
    prefix.set(head, written);
    written += head.length;
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (chunks.length) {
        controller.enqueue(chunks.shift()!);
        return;
      }
      if (!sourceDone) {
        const next = await reader.read();
        if (!next.done) {
          controller.enqueue(next.value);
          return;
        }
        sourceDone = true;
        reader.releaseLock();
      }
      controller.close();
    },
    async cancel(reason) {
      if (sourceDone) return;
      sourceDone = true;
      try { await reader.cancel(reason); } finally { reader.releaseLock(); }
    },
  });
  return { prefix: prefix.subarray(0, written), body: stream };
}

async function inspectImageStream(body: ReadableStream<Uint8Array>) {
  const { prefix, body: rest } = await readStreamPrefix(body, 12);
  return { type: inlineImageType(prefix), body: rest };
}

export async function POST(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const nameHeader = req.headers.get('x-revlet-file-name');
    const contentLength = req.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_ATTACHMENT_BYTES + (nameHeader ? 0 : 64 * 1024)) {
      return NextResponse.json({ ok: false, error: 'Attachment exceeds the per-file limit.' }, { status: 413 });
    }

    let fileBody: ReadableStream<Uint8Array> | undefined;
    let declaredBytes: number;
    let name: string;
    let type: string;
    if (nameHeader) {
      declaredBytes = Number(req.headers.get('x-revlet-file-size') ?? -1);
      if (!req.body || !Number.isSafeInteger(declaredBytes) || declaredBytes < 0 ||
          (contentLength !== null && Number(contentLength) !== declaredBytes)) {
        return NextResponse.json({ ok: false, error: 'Invalid upload length.' }, { status: 400 });
      }
      name = safeDecodeFilename(nameHeader);
      type = req.headers.get('content-type') || 'application/octet-stream';
      fileBody = req.body;
    } else {
      if (!contentLength || !/^\d+$/.test(contentLength)) {
        return NextResponse.json({ ok: false, error: 'Upload length is required.' }, { status: 411 });
      }
      const file = (await req.formData()).get('file');
      if (!(file instanceof File)) {
        return NextResponse.json({ ok: false, error: 'Missing file in upload.' }, { status: 400 });
      }
      declaredBytes = file.size;
      name = safeFilename(file.name);
      type = file.type || 'application/octet-stream';
      fileBody = file.stream();
    }
    if (declaredBytes > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json({ ok: false, error: 'Attachment exceeds the per-file limit.' }, { status: 413 });
    }
    if (!/^[a-z0-9][a-z0-9.+_-]*\/[a-z0-9][a-z0-9.+_-]*$/i.test(type)) type = 'application/octet-stream';
    if (DANGEROUS_DECLARED_TYPES.has(type.toLowerCase())) {
      return NextResponse.json({ ok: false, error: 'Dangerous file type detected. Upload rejected.' }, { status: 415 });
    }

    const accountId = await resolveStalwartAccountIdForSession(session);
    const { authHeader } = getStalwartConfig();
    const jmap = await getJmapSessionMetadata().catch(() => null);
    const uploadUrl = buildJmapBlobUrl(jmap?.uploadUrl, `/jmap/upload/${encodeURIComponent(accountId)}/`, { accountId });

    // Server-side magic-byte validation: inspect leading bytes of the upload stream.
    const { prefix, body: prefixedBody } = await readStreamPrefix(fileBody!, 512);
    if (isDangerousFileType(prefix)) {
      await prefixedBody.cancel().catch(() => {});
      return NextResponse.json({ ok: false, error: 'Dangerous file type detected. Upload rejected.' }, { status: 415 });
    }
    const detectedMime = detectMimeFromMagicBytes(prefix);
    const mimeMatches =
      !detectedMime ||
      type === 'application/octet-stream' ||
      detectedMime === type ||
      (detectedMime === 'application/zip' && isZipContainerCompatible(type));
    if (!mimeMatches) {
      await prefixedBody.cancel().catch(() => {});
      return NextResponse.json(
        { ok: false, error: `File content (${detectedMime}) does not match declared type (${type}).` },
        { status: 400 },
      );
    }
    // Use detected MIME when client did not declare a specific type.
    if (type === 'application/octet-stream' && detectedMime) type = detectedMime;

    let bytes = 0;
    const boundedBody = prefixedBody.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > declaredBytes) throw new Error('Upload length exceeded the declared size.');
        controller.enqueue(chunk);
      },
      flush() {
        if (bytes !== declaredBytes) throw new Error('Upload length did not match the declaration.');
      },
    }));
    const res = await stalwartFetch(uploadUrl, {
      method: 'POST', headers: { Authorization: authHeader, 'Content-Type': type },
      body: boundedBody, timeoutMs: 90000, signal: req.signal,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: 'The mail server could not store the attachment.' }, { status: 502 });
    }

    const data = await res.json();
    if (data?.accountId !== accountId || typeof data.blobId !== 'string' ||
        !/^[a-zA-Z0-9._:-]{1,256}$/.test(data.blobId) || data.blobId === '.' || data.blobId === '..' ||
        data.size !== declaredBytes || bytes !== declaredBytes) {
      return NextResponse.json({ ok: false, error: 'The mail server did not confirm the attachment size.' }, { status: 502 });
    }
    const verificationToken = signAttachmentMeta({ blobId: data.blobId, accountId, ownerEmail: session.email, name, type, size: data.size });
    return NextResponse.json({ ok: true, attachment: {
      blobId: data.blobId, name, type, size: data.size,
      ...(verificationToken ? { verificationToken } : {}),
    } });
  } catch {
    return NextResponse.json({ ok: false, error: 'Upload failed. Reconnect or choose a smaller file and retry.' }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(req.url);
  const blobId = (searchParams.get('blobId') || '').trim();
  const messageId = searchParams.get('messageId') || '';
  const name = safeFilename(searchParams.get('name') || 'attachment');
  const inlineRequested = searchParams.get('inline') === '1';

  if (!blobId || blobId === '.' || blobId === '..' || !/^[a-zA-Z0-9._:-]{1,256}$/.test(blobId)) {
    return NextResponse.json({ ok: false, error: 'Invalid blobId' }, { status: 400 });
  }

  try {
    const accountId = await resolveStalwartAccountIdForSession(session);
    const uploadToken = searchParams.get('uploadToken');
    const upload = !messageId && inlineRequested && uploadToken && uploadToken.length <= 4096
      ? verifyAttachmentMeta(uploadToken, session.email) : null;
    const owned = messageId
      ? await getMailboxMessageBlob(accountId, messageId, blobId, 'attachment')
      : upload?.accountId === accountId && upload.blobId === blobId;
    if (!owned) return NextResponse.json({ ok: false, error: 'Attachment not found.' }, { status: 404 });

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
      { accountId, blobId, name, type: 'application/octet-stream' }
    );

    const res = await stalwartFetch(downloadUrl, {
      method: 'GET',
      headers: { Authorization: authHeader },
      timeoutMs: 90000, signal: req.signal,
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Failed to fetch blob (${res.status})` },
        { status: res.status === 404 ? 404 : 502 }
      );
    }

    if (!res.body) return NextResponse.json({ ok: false, error: 'Attachment body unavailable.' }, { status: 502 });
    const preview = inlineRequested ? await inspectImageStream(res.body) : { body: res.body, type: undefined };
    const allowInline = Boolean(preview.type && SAFE_INLINE_IMAGE_TYPES.has(preview.type));
    const asciiName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const utf8Name = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`);
    return new NextResponse(preview.body, {
      headers: {
        'Content-Type': allowInline ? preview.type! : 'application/octet-stream',
        'Content-Disposition': `${allowInline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': allowInline && preview.type === 'application/pdf' ? 'SAMEORIGIN' : 'DENY',
        'Content-Security-Policy': allowInline && preview.type === 'application/pdf'
          ? "default-src 'none'; frame-ancestors 'self'"
          : "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Failed to download attachment' },
      { status: 500 }
    );
  }
}
