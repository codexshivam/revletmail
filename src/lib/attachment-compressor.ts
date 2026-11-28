'use client';

/**
 * Client-side visually-lossless Image & File Compression Engine for RevletMail.
 *
 * - Images (JPEG/PNG/WebP/BMP >= 40 KB): Downscales oversized photos (> 2048px)
 *   using high-quality Canvas resampling, strips bulky EXIF metadata, preserves
 *   PNG alpha transparency, converts opaque heavy PNGs (> 250 KB) to high-quality
 *   JPEG (0.84), and only keeps the optimized file when savings >= 12%.
 * - Large uncompressed text/data files (CSV/JSON/LOG/SQL/TXT/XML >= 512 KB):
 *   Packages into a standard universally-openable .zip archive using native
 *   browser CompressionStream('deflate-raw') when savings >= 35%.
 * - Already-compressed formats (PDF, DOCX, XLSX, ZIP, MP4, GIF, SVG) are skipped.
 */

export interface CompressionResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  savedPercent: number;
  wasCompressed: boolean;
  method: 'none' | 'image-jpeg' | 'image-png' | 'image-webp' | 'zip-deflate';
}

const COMPRESSION_ENABLED =
  (process.env.NEXT_PUBLIC_ATTACHMENT_COMPRESSION_ENABLED ?? 'true').toLowerCase() !== 'false';
const MAX_IMAGE_DIM = Math.max(
  800,
  Number.parseInt(process.env.NEXT_PUBLIC_IMAGE_MAX_DIMENSION || '2048', 10) || 2048
);
const IMAGE_QUALITY = Math.min(
  0.95,
  Math.max(0.6, Number.parseFloat(process.env.NEXT_PUBLIC_IMAGE_QUALITY || '0.84') || 0.84)
);

const MIN_IMAGE_BYTES = 40 * 1024; // Skip tiny icons < 40 KB
const OPAQUE_PNG_TO_JPEG_MIN_BYTES = 250 * 1024; // Convert opaque PNGs > 250 KB to JPEG
const MIN_TEXT_ZIP_BYTES = 512 * 1024; // Zip raw text/data files >= 512 KB

const COMPRESSIBLE_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
]);

const COMPRESSIBLE_TEXT_EXTENSIONS = new Set([
  'csv',
  'tsv',
  'json',
  'xml',
  'log',
  'txt',
  'sql',
  'html',
  'htm',
  'md',
  'yaml',
  'yml',
]);

function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  // Sample a grid of pixels to detect alpha < 250 quickly without scanning millions of pixels
  const sampleW = Math.min(width, 256);
  const sampleH = Math.min(height, 256);
  const tmp = document.createElement('canvas');
  tmp.width = sampleW;
  tmp.height = sampleH;
  const tctx = tmp.getContext('2d');
  if (!tctx) return true;
  tctx.drawImage(ctx.canvas, 0, 0, sampleW, sampleH);
  const data = tctx.getImageData(0, 0, sampleW, sampleH).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) return true;
  }
  return false;
}

async function compressImageFile(file: File, preserveFormat = false): Promise<CompressionResult> {
  const noop: CompressionResult = {
    file,
    originalSize: file.size,
    compressedSize: file.size,
    savedBytes: 0,
    savedPercent: 0,
    wasCompressed: false,
    method: 'none',
  };

  if (file.size < MIN_IMAGE_BYTES || typeof window === 'undefined') return noop;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    let targetW = bitmap.width;
    let targetH = bitmap.height;

    if (targetW > MAX_IMAGE_DIM || targetH > MAX_IMAGE_DIM) {
      const ratio = Math.min(MAX_IMAGE_DIM / targetW, MAX_IMAGE_DIM / targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return noop;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const lowerType = file.type.toLowerCase();
    let outMime: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';
    let outExt = '.jpg';
    let method: CompressionResult['method'] = 'image-jpeg';

    if (lowerType === 'image/png') {
      const transparent = hasTransparency(ctx, targetW, targetH);
      if (preserveFormat || transparent || file.size < OPAQUE_PNG_TO_JPEG_MIN_BYTES) {
        outMime = 'image/png';
        outExt = '.png';
        method = 'image-png';
      } else {
        // Opaque heavy PNG photo/screenshot -> visually lossless JPEG
        outMime = 'image/jpeg';
        outExt = '.jpg';
        method = 'image-jpeg';
      }
    } else if (lowerType === 'image/webp') {
      outMime = 'image/webp';
      outExt = '.webp';
      method = 'image-webp';
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outMime, outMime === 'image/png' ? undefined : IMAGE_QUALITY)
    );

    if (!blob || blob.size >= file.size * 0.88) {
      // Only keep compressed version if it saves at least 12%
      return noop;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    const nextName =
      outMime === lowerType || (outMime === 'image/jpeg' && lowerType === 'image/jpg')
        ? file.name
        : `${baseName}${outExt}`;

    const compressedFile = new File([blob], nextName, {
      type: outMime,
      lastModified: file.lastModified,
    });
    const savedBytes = file.size - compressedFile.size;
    return {
      file: compressedFile,
      originalSize: file.size,
      compressedSize: compressedFile.size,
      savedBytes,
      savedPercent: Math.round((savedBytes / file.size) * 100),
      wasCompressed: true,
      method,
    };
  } catch {
    return noop;
  } finally {
    bitmap?.close();
  }
}

// Standard IEEE 802.3 CRC32 for PKZIP
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildSingleFileZip(fileName: string, rawBytes: Uint8Array, deflated: Uint8Array): Uint8Array {
  const nameBytes = new TextEncoder().encode(fileName);
  const checksum = crc32(rawBytes);

  // Local file header (30 bytes + name)
  const localHeader = new Uint8Array(30 + nameBytes.length);
  const lv = new DataView(localHeader.buffer);
  lv.setUint32(0, 0x04034b50, true); // Local file header signature
  lv.setUint16(4, 20, true); // Version needed (2.0)
  lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
  lv.setUint16(8, 8, true); // Compression method: DEFLATE
  lv.setUint16(10, 0, true); // Mod time
  lv.setUint16(12, 0x5421, true); // Mod date
  lv.setUint32(14, checksum, true);
  lv.setUint32(18, deflated.length, true);
  lv.setUint32(22, rawBytes.length, true);
  lv.setUint16(26, nameBytes.length, true);
  lv.setUint16(28, 0, true);
  localHeader.set(nameBytes, 30);

  // Central directory header (46 bytes + name)
  const centralHeader = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(centralHeader.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0x0800, true);
  cv.setUint16(10, 8, true);
  cv.setUint16(12, 0, true);
  cv.setUint16(14, 0x5421, true);
  cv.setUint32(16, checksum, true);
  cv.setUint32(20, deflated.length, true);
  cv.setUint32(24, rawBytes.length, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint16(30, 0, true);
  cv.setUint16(32, 0, true);
  cv.setUint16(34, 0, true);
  cv.setUint16(36, 0, true);
  cv.setUint32(38, 0, true);
  cv.setUint32(42, 0, true); // Offset of local header
  centralHeader.set(nameBytes, 46);

  const centralOffset = localHeader.length + deflated.length;

  // End of central directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, centralHeader.length, true);
  ev.setUint32(16, centralOffset, true);
  ev.setUint16(20, 0, true);

  const out = new Uint8Array(localHeader.length + deflated.length + centralHeader.length + eocd.length);
  out.set(localHeader, 0);
  out.set(deflated, localHeader.length);
  out.set(centralHeader, centralOffset);
  out.set(eocd, centralOffset + centralHeader.length);
  return out;
}

async function compressTextFileToZip(file: File): Promise<CompressionResult> {
  const noop: CompressionResult = {
    file,
    originalSize: file.size,
    compressedSize: file.size,
    savedBytes: 0,
    savedPercent: 0,
    wasCompressed: false,
    method: 'none',
  };

  if (
    file.size < MIN_TEXT_ZIP_BYTES ||
    typeof window === 'undefined' ||
    typeof CompressionStream === 'undefined'
  ) {
    return noop;
  }

  try {
    const rawBuffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(rawBuffer);
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    void writer.write(rawBytes);
    void writer.close();

    const deflatedBuffer = await new Response(cs.readable).arrayBuffer();
    const deflatedBytes = new Uint8Array(deflatedBuffer);
    const zipBytes = buildSingleFileZip(file.name, rawBytes, deflatedBytes);

    // Only replace with .zip if it saves at least 35%
    if (zipBytes.length >= file.size * 0.65) {
      return noop;
    }

    const zipCopy = new Uint8Array(zipBytes.length);
    zipCopy.set(zipBytes);
    const zipFile = new File([zipCopy.buffer], `${file.name}.zip`, {
      type: 'application/zip',
      lastModified: file.lastModified,
    });
    const savedBytes = file.size - zipFile.size;
    return {
      file: zipFile,
      originalSize: file.size,
      compressedSize: zipFile.size,
      savedBytes,
      savedPercent: Math.round((savedBytes / file.size) * 100),
      wasCompressed: true,
      method: 'zip-deflate',
    };
  } catch {
    return noop;
  }
}

export async function optimizeAttachmentForUpload(file: File, options: { preserveImageFormat?: boolean } = {}): Promise<CompressionResult> {
  const noop: CompressionResult = {
    file,
    originalSize: file.size,
    compressedSize: file.size,
    savedBytes: 0,
    savedPercent: 0,
    wasCompressed: false,
    method: 'none',
  };

  if (!COMPRESSION_ENABLED) return noop;

  const lowerType = (file.type || '').toLowerCase();
  if (COMPRESSIBLE_IMAGE_TYPES.has(lowerType)) {
    return compressImageFile(file, options.preserveImageFormat);
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (COMPRESSIBLE_TEXT_EXTENSIONS.has(ext) || lowerType.startsWith('text/')) {
    return compressTextFileToZip(file);
  }

  return noop;
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
