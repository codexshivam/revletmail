import { JmapEmail } from '@/types/schema';

const SEARCH_OPERATOR_PREFIXES = [
  'in:',
  'from:',
  'to:',
  'cc:',
  'bcc:',
  'subject:',
  'filename:',
  'after:',
  'before:',
  'size:',
  'has:',
  'is:',
  '-',
];

export function tokenizeSearchQuery(query: string): string[] {
  const tokens: string[] = [];
  const regex = /[^\s"]*"[^"]*"[^\s"]*|[^\s]+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(query)) !== null) {
    if (match[0]) tokens.push(match[0]);
  }
  return tokens;
}

export function stripQuotes(value: string): string {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    return value.slice(1, -1);
  }
  return value.replace(/"/g, '');
}

export function extractSearchHighlightTerms(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return tokenizeSearchQuery(q)
    .filter((t) => !SEARCH_OPERATOR_PREFIXES.some((p) => t.startsWith(p)))
    .map((t) => stripQuotes(t).trim())
    .filter((t) => t.length >= 2);
}

export function buildSearchableEmailText(email: JmapEmail): string {
  const strippedHtml = email.bodyHtml
    ? email.bodyHtml
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
    : '';
  const body = (email.bodyText || strippedHtml || email.snippet || '').slice(0, 6000);
  const attachNames = (email.attachments || []).map((a) => a.name).join(' ');
  const participants = [
    email.from.name,
    email.from.email,
    ...(email.to || []).flatMap((t) => [t.name, t.email]),
    ...(email.cc || []).flatMap((c) => [c.name, c.email]),
    ...(email.bcc || []).flatMap((b) => [b.name, b.email]),
  ]
    .filter(Boolean)
    .join(' ');
  return `${email.subject} ${participants} ${body} ${attachNames}`.toLowerCase();
}
