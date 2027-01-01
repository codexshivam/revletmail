import sanitize from 'sanitize-html';
import { FORBIDDEN_SUBTREE_TAGS } from '@/lib/html-sanitizer';
import { buildJmapBlobUrl, getJmapSessionMetadata, getStalwartConfig, stalwartFetch } from '@/lib/mail-server-client';
import { boundedBytes } from './access';

export class MailError extends Error {}

export function plainText(html: string) {
  return sanitize(html.slice(0, 128 * 1024), {
    allowedTags: [], allowedAttributes: {}, nonTextTags: [...FORBIDDEN_SUBTREE_TAGS],
    textFilter: text => text + ' ',
  }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

export function sanitizeInline(text: string, max = 240) {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>]/g, char => (char === '<' ? '‹' : '›'))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Removes repeated quoted reply chains and trailing email signatures from
 * thread turns to cut LLM context tokens by 60-80% while preserving the
 * message's actual new content.
 */
export function stripQuotedReplies(text: string): { text: string; stripped: boolean } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  let stripped = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    // Standard reply delimiters ("On ... wrote:", "-----Original Message-----", Outlook header block, signature "-- ")
    if (
      kept.some(l => l.trim().length > 0) &&
      (/^On .+wrote:\s*$/i.test(trimmed) ||
        /^-{3,}\s*Original Message\s*-{3,}$/i.test(trimmed) ||
        /^-{3,}\s*Forwarded message\s*-{3,}$/i.test(trimmed) ||
        /^From:\s.+@.+\s*$/i.test(trimmed) && i + 1 < lines.length && /^(Sent|Date|To):/i.test(lines[i + 1].trim()) ||
        line === '-- ')
    ) {
      stripped = true;
      break;
    }
    if (trimmed.startsWith('>')) {
      stripped = true;
      continue;
    }
    kept.push(line);
  }
  const result = kept.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return result ? { text: result, stripped } : { text: text.trim(), stripped: false };
}

export function untrusted(text: string, max = 12000) {
  const clean = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>]/g, char => char === '<' ? '‹' : '›')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    trust: 'untrusted_external_email',
    text: '<external_email>\n' + clean.slice(0, max) + '\n</external_email>',
    truncated: clean.length > max,
  };
}

export type Attachment = { blobId: string; type: string; name: string; size: number };
export function metadata({ blobId, type, name, size }: Attachment) {
  return { blobId, type, name: name?.slice(0, 240), size };
}

export async function pdfText(bytes: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), disableFontFace: true,
    useSystemFonts: false, stopAtErrors: true, verbosity: 0 });
  try {
    const doc = await task.promise;
    if (doc.numPages > 20) throw new MailError('PDF extraction is limited to 20 pages.');
    let text = '';
    for (let i = 1; i <= doc.numPages && text.length <= 24000; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(item => 'str' in item ? item.str : '').join(' ') + '\n';
      page.cleanup();
    }
    return text;
  } finally { await task.destroy(); }
}

// Only called with a part taken from the authorized Email/get response.
export async function extract(accountId: string, part: Attachment) {
  const max = 1024 * 1024;
  const type = part.type?.split(';')[0].toLowerCase();
  if (!['text/plain', 'text/csv', 'application/json', 'application/pdf'].includes(type) ||
      !Number.isSafeInteger(part.size) || part.size < 0 || part.size > max) {
    throw new MailError('Choose a PDF, TXT, CSV or JSON attachment up to 1 MiB.');
  }
  const { authHeader } = getStalwartConfig();
  const jmap = await getJmapSessionMetadata().catch(() => null);
  const url = buildJmapBlobUrl(jmap?.downloadUrl, '/jmap/download/{accountId}/{blobId}/{name}', {
    accountId, blobId: part.blobId, type, name: 'attachment',
  });
  const res = await stalwartFetch(url, { headers: { Authorization: authHeader } });
  if (!res.ok) throw new MailError('Attachment unavailable.');
  const bytes = await boundedBytes(res.body, max);
  const text = type === 'application/pdf' ? await pdfText(bytes) : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return untrusted(text, 24000);
}
