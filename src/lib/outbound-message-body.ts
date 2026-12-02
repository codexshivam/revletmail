import { escapeHtmlText, sanitizeEmailHtml } from '@/lib/html-sanitizer';

export function buildOutboundMessageBody(input: {
  bodyText: string;
  bodyHtml?: string;
  quotedText?: string;
  signatureHtml?: string;
}) {
  const bodyText = input.bodyText.trimEnd();
  const quote = input.quotedText?.trim() || '';
  const signature = sanitizeEmailHtml(input.signatureHtml || '', { preserveReadingStyles: true, preserveInlineCid: true });
  const signatureText = typeof document !== 'undefined' && signature
    ? (() => {
        const template = document.createElement('template');
        template.innerHTML = signature;
        template.content.querySelectorAll('br, p, div, li').forEach((element) => element.after('\n'));
        return template.content.textContent?.trim() || '';
      })()
    : '';
  const html = input.bodyHtml?.trim()
    ? sanitizeEmailHtml(input.bodyHtml, { preserveReadingStyles: true, preserveInlineCid: true })
    : `<div style="white-space: pre-wrap">${escapeHtmlText(bodyText)}</div>`;
  return {
    bodyText: [bodyText, signatureText ? `--\n${signatureText}` : '', quote].filter(Boolean).join('\n\n'),
    bodyHtml: html +
      (signature ? `<div style="margin-top:16px">${signature}</div>` : '') +
      (quote ? `<div class="gmail_quote"><blockquote type="cite" style="white-space: pre-wrap">${escapeHtmlText(quote)}</blockquote></div>` : ''),
  };
}
