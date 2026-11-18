/**
 * Strips script tags, javascript:/vbscript:/data:text/html URIs, and inline
 * DOM event handlers from form inputs and pasted field content.
 */
const SCRIPT_BLOCK_RE = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const SCRIPT_TAG_RE = /<\/?script\b[^>]*>/gi;
const DANGEROUS_URI_RE = /\b(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;
const INLINE_HANDLER_RE = /\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

export function stripScriptPayloads(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(SCRIPT_BLOCK_RE, '')
    .replace(SCRIPT_TAG_RE, '')
    .replace(DANGEROUS_URI_RE, '')
    .replace(INLINE_HANDLER_RE, '');
}
