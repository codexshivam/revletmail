import { JmapEmail } from '@/types/schema';

const SEARCH_OPERATOR_PREFIXES = [
  'in:',
  'from:',
  'to:',
  'cc:',
  'bcc:',
  'subject:',
  'body:',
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

export function parseMailSearch(query: string, mailboxNames: Map<string, Record<string, unknown>>, self: string) {
  const conditions: Record<string, unknown>[] = [];
  const filenames: string[] = [];
  const text: string[] = [];
  let scope = '';
  const tokens = query.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const invalid = (error: string) => ({ error });
  for (const token of tokens) {
    const parsed = /^(-?)(from|to|cc|bcc|subject|body|filename|size|has|is|before|after|in):(?:"([^"]*)"|([^"]+))$/i.exec(token);
    if (!parsed) {
      const incomplete = /^-?(from|to|cc|bcc|subject|body|filename|size|has|is|before|after|in):(?:"")?$/i.exec(token);
      if (incomplete) return invalid(`Enter a value for ${incomplete[1].toLowerCase()}.`);
      if (/^-?(?:in|filename):/i.test(token)) return invalid('Enter a folder or attachment filename.');
      if (token.startsWith('-') && token.length > 1) {
        conditions.push({ operator: 'NOT', conditions: [{ text: token.slice(1).replace(/^"|"$/g, '') }] });
      } else text.push(token);
      continue;
    }
    const [, negated, rawKey, quoted, bare] = parsed;
    const key = rawKey.toLowerCase();
    const value = (quoted ?? bare).trim();
    const lower = value.toLowerCase();
    let condition: Record<string, unknown> | undefined;
    if (!value) return invalid(`Enter a value for ${key}.`);
    if (key === 'in') {
      if (negated || scope) return invalid('Choose one positive folder filter.');
      if (!['all', 'anywhere', 'starred'].includes(lower) && !mailboxNames.has(lower)) return invalid('Unknown search folder.');
      scope = lower;
      if (lower === 'starred') condition = { hasKeyword: '$flagged' };
      else if (mailboxNames.has(lower)) condition = mailboxNames.get(lower);
    } else if (key === 'filename') {
      if (negated) return invalid('Excluded attachment filenames are not supported.');
      filenames.push(lower);
      condition = { hasAttachment: true };
    } else if (['from', 'to', 'cc', 'bcc', 'subject', 'body'].includes(key)) {
      condition = { [key]: key !== 'subject' && key !== 'body' && lower === 'me' ? self : value };
    } else if (key === 'has' && lower === 'attachment') condition = { hasAttachment: true };
    else if (key === 'is') {
      if (lower === 'unread') condition = { notKeyword: '$seen' };
      else if (lower === 'read') condition = { hasKeyword: '$seen' };
      else if (lower === 'starred' || lower === 'flagged') condition = { hasKeyword: '$flagged' };
      else return invalid('Unknown message status.');
    } else if (key === 'before' || key === 'after') {
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return invalid('Enter a valid search date.');
      if (key === 'before' && /^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCHours(23, 59, 59, 999);
      condition = { [key]: date.toISOString() };
    } else if (key === 'size') {
      const size = /^([<>]?)(\d{1,9})([bkmg]?)$/i.exec(value);
      if (!size) return invalid('Enter a valid message size.');
      const bytes = Number(size[2]) * 1024 ** 'bkmg'.indexOf(size[3].toLowerCase() || 'b');
      condition = size[1] === '<' ? { maxSize: Math.max(0, bytes - 1) } : { minSize: bytes + Number(size[1] === '>') };
      if (size[1] === '<' && bytes === 0) condition = { minSize: 1, maxSize: 0 };
    } else return invalid(`Unsupported ${key} filter.`);

    if (condition) conditions.push(negated ? { operator: 'NOT', conditions: [condition] } : condition);
  }
  if (text.length) conditions.push({ text: text.join(' ') });
  return { scope, filenames, conditions };
}
