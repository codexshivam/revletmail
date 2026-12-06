import { JmapEmail } from '@/types/schema';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';

export function formatChatListDate(dateInput: string | Date | number): string {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatFullDate(dateInput: string | Date | number): string {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return '';

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[date.getMonth()];
  const day = date.getDate();
  const year = date.getFullYear();

  let hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;

  return `${month} ${day}, ${year} ${hours}:${minutes} ${ampm}`;
}

export function escapeExportHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatRecipientList(list?: { name?: string; email: string }[], fallback?: string): string {
  if (!list || list.length === 0) return fallback || '';
  return list
    .map((a) =>
      a.name && a.name.toLowerCase() !== a.email.toLowerCase()
        ? `${a.name} <${a.email}>`
        : a.email
    )
    .join(', ');
}

export function prepareEmailHtmlForExport(
  rawHtml: string,
  scopeId: string
): { styles: string; bodyHtml: string } {
  const sanitizedBody = sanitizeEmailHtml(rawHtml, { sandboxedDocument: true, blockRemoteImages: true });
  return {
    styles: '',
    bodyHtml: `<div id="${scopeId}"><div class="email-root">${sanitizedBody}</div></div>`,
  };
}

export async function embedExportImages(messages: JmapEmail[]): Promise<JmapEmail[]> {
  let budget = 5 * 1024 * 1024;
  const prepared: JmapEmail[] = [];
  const normalizeCid = (cid: string) => {
    try { cid = decodeURIComponent(cid); } catch {}
    return cid.replace(/^<|>$/g, '').trim().toLowerCase();
  };
  for (const message of messages) {
    const template = document.createElement('template');
    template.innerHTML = message.bodyHtml || '';
    const images = Array.from(template.content.querySelectorAll('img[src^="cid:" i]')).slice(0, 24);
    for (const image of images) {
      const cid = normalizeCid((image.getAttribute('src') || '').slice(4));
      const attachment = message.attachments?.find(item => item.cid && normalizeCid(item.cid) === cid);
      if (!attachment || budget <= 0) continue;
      const query = new URLSearchParams({ messageId: message.id, blobId: attachment.blobId, name: attachment.name, type: attachment.type, inline: '1' });
      try {
        const response = await fetch(`/api/mail/attachments?${query}`, { signal: AbortSignal.timeout(5000) });
        const type = response.headers.get('content-type') || '';
        if (!response.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type) || !response.body) continue;
        const reader = response.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            budget -= value.byteLength;
            if (budget < 0) break;
            chunks.push(Uint8Array.from(value));
          }
        } finally { await reader.cancel().catch(() => {}); }
        if (budget < 0) continue;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const file = new FileReader();
          file.onload = () => resolve(String(file.result));
          file.onerror = reject;
          file.readAsDataURL(new Blob(chunks, { type }));
        });
        image.setAttribute('src', dataUrl);
      } catch {
        // Export the remaining message when an inline attachment is unavailable.
      }
    }
    prepared.push({ ...message, bodyHtml: template.innerHTML });
  }
  return prepared;
}

export function buildExportHtmlDocument(messages: JmapEmail[], title: string): string {
  const collectedStyles: string[] = [];
  const blocks = messages
    .map((msg, idx) => {
      const toText = formatRecipientList(msg.to, msg.deliveredTo);
      const ccText = formatRecipientList(msg.cc);
      let bodyMarkup: string;
      if (msg.bodyHtml && msg.bodyHtml.trim()) {
        const prepared = prepareEmailHtmlForExport(
          msg.bodyHtml,
          `revlet-export-msg-${idx}`
        );
        if (prepared.styles) {
          collectedStyles.push(prepared.styles);
        }
        bodyMarkup = prepared.bodyHtml;
      } else {
        bodyMarkup = `<pre style="white-space: pre-wrap; font-family: inherit; margin: 0;">${escapeExportHtml(
          msg.bodyText || msg.snippet || ''
        )}</pre>`;
      }
      const attMarkup =
        msg.attachments && msg.attachments.length > 0
          ? `<div class="attachments"><strong>Attachments (${msg.attachments.length}):</strong> ${msg.attachments
              .map((att) => `${escapeExportHtml(att.name)} (${Math.max(1, Math.round(att.size / 1024))} KB)`)
              .join(', ')}</div>`
          : '';

      return `
        <article class="message ${idx > 0 ? 'message-reply' : ''}">
          <div class="meta">
            <div class="meta-row"><span class="meta-label">From:</span> ${escapeExportHtml(
              msg.from.name ? `${msg.from.name} <${msg.from.email}>` : msg.from.email
            )}</div>
            <div class="meta-row"><span class="meta-label">To:</span> ${escapeExportHtml(toText)}</div>
            ${
              ccText
                ? `<div class="meta-row"><span class="meta-label">Cc:</span> ${escapeExportHtml(ccText)}</div>`
                : ''
            }
            <div class="meta-row"><span class="meta-label">Date:</span> ${escapeExportHtml(
              new Date(msg.receivedAt).toLocaleString()
            )}</div>
          </div>
          <div class="body-content">${bodyMarkup}</div>
          ${attMarkup}
        </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; form-action 'none'">
  <meta charset="utf-8">
  <title>${escapeExportHtml(title)}</title>
  <style>
    @media print {
      body { margin: 0; padding: 10mm; font-size: 11pt; }
      @page { margin: 12mm; }
      .meta, .attachments { break-inside: avoid; }
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      max-width: 820px;
      margin: 28px auto;
      padding: 0 24px 40px 24px;
      line-height: 1.6;
      color: #0f172a;
      background: #ffffff;
    }
    .doc-header {
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .subject {
      font-size: 20px;
      font-weight: 700;
      margin: 0 0 4px 0;
      color: #020617;
    }
    .thread-count {
      font-size: 12px;
      color: #64748b;
    }
    .message {
      padding: 16px 0;
    }
    .message-reply {
      border-top: 1px solid #e2e8f0;
      margin-top: 8px;
    }
    .meta {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 14px;
    }
    .meta-row {
      font-size: 12px;
      color: #475569;
      margin-bottom: 3px;
      word-break: break-word;
    }
    .meta-row:last-child { margin-bottom: 0; }
    .meta-label {
      font-weight: 600;
      color: #0f172a;
      display: inline-block;
      min-width: 48px;
    }
    .body-content {
      font-size: 14px;
      color: #0f172a;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .body-content .email-root {
      overflow-x: hidden;
    }
    .body-content img {
      max-width: 100% !important;
      height: auto !important;
    }
    .body-content table {
      max-width: 100% !important;
    }
    .body-content a {
      color: #2563eb;
      text-decoration: underline;
    }
    .body-content .email-header a,
    .body-content .email-header a:link,
    .body-content .email-header a:visited {
      color: #ffffff !important;
      text-decoration: none !important;
    }
    .body-content ul, .body-content ol {
      padding-left: 24px;
    }
    .body-content pre, .body-content code {
      white-space: pre-wrap;
      word-break: break-word;
    }
    .body-content blockquote {
      margin: 8px 0 0 0;
      padding-left: 12px;
      border-left: 2px solid #cbd5e1;
      color: #475569;
    }
    .attachments {
      margin-top: 12px;
      padding: 8px 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      font-size: 12px;
      color: #334155;
    }
  </style>
  ${collectedStyles.length ? `<style>${collectedStyles.join('\n')}</style>` : ''}
</head>
<body>
  <div class="doc-header">
    <h1 class="subject">${escapeExportHtml(title)}</h1>
    <div class="thread-count">RevletMail &middot; ${messages.length} ${
      messages.length === 1 ? 'message' : 'messages'
    }</div>
  </div>
  ${blocks}
</body>
</html>`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function sanitizeExportFilename(subject?: string): string {
  return (
    (subject || 'message')
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'message'
  );
}
