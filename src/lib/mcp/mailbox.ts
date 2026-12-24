import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { mailboxRole, moveMailMessages } from '@/lib/mail-folder-actions';
import { parseMailSearch } from '@/lib/mail-search-parser';
import { parseSecurityDetails } from '@/lib/email-parsers';
import { submitOutboundMail } from '@/lib/mail-submission';
import { saveMailDraft } from '@/lib/mail-drafts';
import { scheduleMail } from '@/lib/mail-schedule';
import { fetchPersistedUserState } from '@/lib/user-settings-store';
import { type Principal, control } from './access';
import { type Attachment, metadata, extract, plainText, sanitizeInline, stripQuotedReplies, untrusted, MailError } from './content';

type Folder = { id: string; name: string; role?: string; totalEmails: number; unreadEmails: number };
type Address = { email: string; name?: string };
type Message = {
  id: string; threadId: string; from?: Address[]; to?: Address[]; cc?: Address[]; bcc?: Address[];
  'header:Delivered-To:asText:all'?: string[]; 'header:X-Original-To:asText:all'?: string[];
  subject?: string; receivedAt: string; preview?: string; keywords?: Record<string, boolean>;
  messageId?: string[]; references?: string[]; attachments?: Attachment[];
  headers?: Array<{ name: string; value: string }>; textBody?: { partId: string }[]; htmlBody?: { partId: string }[];
  bodyValues?: Record<string, { value: string; isTruncated?: boolean }>;
};

const envelope = ['id', 'from', 'to', 'cc', 'bcc', 'header:Delivered-To:asText:all', 'header:X-Original-To:asText:all'];
const summary = ['threadId', 'subject', 'receivedAt', 'preview', 'keywords'];
const norm = (s: string) => (s.match(/<([^<>]+)>/)?.[1] || s).trim().toLowerCase();

function addresses(m: Message) {
  return [...(m.to || []), ...(m.cc || []), ...(m.bcc || []), ...(m.from || [])].map(a => a.email)
    .concat(m['header:Delivered-To:asText:all'] || [], m['header:X-Original-To:asText:all'] || []).map(norm);
}

export function permitted(p: Principal, message: Message, write = false) {
  return addresses(message).every(email => {
    if (!p.sharedMailboxAddresses.includes(email)) return true;
    const role = p.sharedMailboxes.find(g => g.email === email)?.accessLevel;
    return p.scopes.includes('mail:shared') && (role === 'FULL_ACCESS' || !write && role === 'READ_ONLY');
  });
}

async function jmap(accountId: string, method: string, args: object) {
  const response = await callStalwartJmap([[method, { ...args, accountId }, 'mcp']]);
  const result = response.methodResponses?.find(([name, , tag]) => name === method && tag === 'mcp')?.[1];
  if (!result || result.accountId !== accountId) throw new MailError('Mailbox operation unavailable.');
  return result;
}

async function messages(account: string, ids: string[], properties: string[], body = false): Promise<Message[]> {
  if (!ids.length) return [];
  const result = await jmap(account, 'Email/get', { ids, properties: [...envelope, ...properties],
    ...(body ? { fetchTextBodyValues: true, fetchHTMLBodyValues: true, maxBodyValueBytes: 32768 } : {}) });
  if (!Array.isArray(result.list) || result.list.some(m => !ids.includes(m.id))) throw new MailError('Message unavailable.');
  return result.list;
}

async function selected(p: Principal, account: string, id: string, properties: string[]) {
  const [m] = await messages(account, [id], properties);
  if (!m || !permitted(p, m)) throw new MailError('Message unavailable.');
  return m;
}

async function folders(account: string): Promise<Folder[]> {
  return (await jmap(account, 'Mailbox/get', { ids: null, properties: ['id', 'role', 'name', 'totalEmails', 'unreadEmails'] })).list;
}
export async function listFolders(p: Principal) {
  return { folders: (await folders(await resolveStalwartAccountIdForSession(p))).map(f =>
    ({ id: f.id, name: f.name, role: mailboxRole(f), total: f.totalEmails, unread: f.unreadEmails })) };
}

export async function search(p: Principal, query: string, limit: number, offset: number, shared?: string) {
  if (shared && !p.sharedMailboxes.some(g => g.email === shared && ['READ_ONLY', 'FULL_ACCESS'].includes(g.accessLevel))) {
    throw new MailError('Shared inbox read access required.');
  }
  const account = await resolveStalwartAccountIdForSession(p);
  const names = new Map<string, Record<string, unknown>>();
  for (const f of await folders(account)) {
    for (const key of [f.name, f.role, mailboxRole(f)]) if (key) names.set(key.toLowerCase(), { inMailbox: f.id });
  }
  const parsed = parseMailSearch(query, names, p.email);
  if ('error' in parsed) throw new MailError(parsed.error);
  const { conditions, filenames } = parsed;
  if (shared) conditions.push({ operator: 'OR', conditions: [
    { to: shared }, { cc: shared }, { bcc: shared }, { header: ['Delivered-To', shared] }, { header: ['X-Original-To', shared] },
  ] });
  const filter = conditions.length > 1 ? { operator: 'AND', conditions } : conditions[0];
  const { ids } = await jmap(account, 'Email/query', {
    filter, position: offset, limit, sort: [{ property: 'receivedAt', isAscending: false }],
  });
  const rows = await messages(account, ids, filenames.length ? [...summary, 'attachments'] : summary);
  const seen = new Set<string>();
  const emails = rows.filter(m => {
    if (!permitted(p, m) || !filenames.every(name => m.attachments?.some(a => a.name?.toLowerCase() === name))) return false;
    if (shared && (!addresses(m).includes(shared) || seen.has(m.threadId))) return false;
    seen.add(m.threadId);
    return true;
  }).map(m => ({
    id: m.id,
    threadId: m.threadId,
    from: m.from?.[0]?.name ? `${sanitizeInline(m.from[0].name, 80)} (${m.from[0].email})` : m.from?.[0]?.email,
    subject: sanitizeInline(m.subject || '', 200),
    date: m.receivedAt,
    snippet: sanitizeInline(plainText(m.preview || ''), 160),
    unread: !m.keywords?.$seen,
    ...(m.keywords?.$flagged ? { flagged: true } : {}),
  }));
  return { emails, nextOffset: ids.length === limit ? offset + limit : null };
}

function compactAddresses(list?: Address[]) {
  if (!list?.length) return undefined;
  return list.map(a => (a.name ? `${sanitizeInline(a.name, 80)} (${a.email})` : a.email));
}

export async function getThread(
  p: Principal,
  threadId: string,
  offset: number,
  options: { includeQuoted?: boolean; includeAuth?: boolean; maxBodyChars?: number } = {},
) {
  const { includeQuoted = false, includeAuth = false, maxBodyChars = 4000 } = options;
  const account = await resolveStalwartAccountIdForSession(p);
  const { list } = await jmap(account, 'Thread/get', { ids: [threadId] });
  const ids: string[] = list?.find((t: { id: string }) => t.id === threadId)?.emailIds;
  if (!Array.isArray(ids)) throw new MailError('Thread unavailable.');
  const rows = await messages(account, ids.slice(offset, offset + 20),
    [...summary, 'attachments', ...(includeAuth ? ['headers'] : []), 'textBody', 'htmlBody', 'bodyValues'], true);
  const items = rows.filter(m => m.threadId === threadId && permitted(p, m)).map(m => {
    const parts = m.textBody?.length ? m.textBody : m.htmlBody;
    const values = (parts || []).map(part => m.bodyValues?.[part.partId]);
    const rawText = values.map(v => v?.value || '').join('\n');
    const normalized = m.textBody?.length ? rawText : plainText(rawText);
    const compacted = includeQuoted ? { text: normalized, stripped: false } : stripQuotedReplies(normalized);
    const body = untrusted(compacted.text, maxBodyChars);
    body.truncated ||= values.some(v => v?.isTruncated);
    const cc = compactAddresses(m.cc);
    const attachments = m.attachments?.length ? m.attachments.map(metadata) : undefined;
    return {
      id: m.id,
      from: compactAddresses(m.from),
      to: compactAddresses(m.to),
      ...(cc ? { cc } : {}),
      subject: sanitizeInline(m.subject || '', 200),
      date: m.receivedAt,
      body,
      ...(compacted.stripped ? { quotedRepliesStripped: true } : {}),
      ...(includeAuth ? { authentication: parseSecurityDetails(m.headers) } : {}),
      ...(attachments ? { attachments } : {}),
    };
  });
  if (!items.length) throw new MailError('Thread unavailable.');
  return { messages: items, nextOffset: ids.length > offset + 20 ? offset + 20 : null };
}

export async function attachment(p: Principal, emailId: string, blobId: string, read: boolean) {
  const account = await resolveStalwartAccountIdForSession(p);
  const msg = await selected(p, account, emailId, ['attachments']);
  const part = msg.attachments?.find(a => a.blobId === blobId);
  if (!part) throw new MailError('Attachment unavailable.');
  return { ...metadata(part), ...(read ? { content: await extract(account, part) } : {}) };
}

export async function triage(p: Principal, emailIds: string[], action: string, folder?: 'inbox' | 'archive' | 'spam' | 'trash') {
  const ids = [...new Set(emailIds)];
  const account = await resolveStalwartAccountIdForSession(p);
  const rows = await messages(account, ids, []);
  if (new Set(rows.map(m => m.id)).size !== ids.length || !rows.every(m => permitted(p, m, true))) {
    throw new MailError('One or more messages are unavailable or require full shared access.');
  }
  let updated: string[];
  if (action === 'archive' || action === 'move') {
    const target = action === 'archive' ? 'archive' : folder;
    if (!target) throw new MailError('Choose a destination folder.');
    updated = (await moveMailMessages({ accountId: account, ids, folder: target })).updated;
  } else {
    const key = ['star', 'unstar'].includes(action) ? 'keywords/$flagged' : 'keywords/$seen';
    const patch = { [key]: ['read', 'star'].includes(action) ? true : null };
    const update = Object.fromEntries(ids.map(id => [id, patch]));
    const result = await jmap(account, 'Email/set', { update });
    updated = ids.filter(id => Object.hasOwn(result.updated || {}, id));
  }
  return { updated, failed: ids.filter(id => !updated.includes(id)) };
}

type Compose = {
  to: string[]; cc?: string[]; bcc?: string[]; fromEmail?: string; subject: string; bodyText: string;
  replyToId?: string; sendAt?: string; includeSignature?: boolean; submissionId?: string;
};

export async function compose(p: Principal, mode: 'draft' | 'send' | 'schedule', input: Compose) {
  if (mode !== 'draft' && (p.quota.dailyRemaining <= 0 || p.quota.monthlyRemaining <= 0)) {
    throw new MailError('Sending limit reached. Check revletmail://quota.');
  }
  if (mode === 'schedule' && p.expiresAt !== null && Date.parse(input.sendAt || '') >= p.expiresAt) {
    throw new MailError('Choose a delivery time before this credential expires.');
  }
  const fromEmail = input.fromEmail || p.email;
  if (p.sharedMailboxAddresses.includes(fromEmail) && (!p.scopes.includes('mail:shared') ||
      !p.sharedMailboxes.some(g => g.email === fromEmail && ['FULL_ACCESS', 'SEND_AS'].includes(g.accessLevel)))) {
    throw new MailError('Shared sender permission required.');
  }
  const headers: { inReplyTo?: string[]; references?: string[] } = {};
  if (input.replyToId) {
    if (!p.scopes.includes('mail:read')) throw new MailError('Replies require mail:read.');
    const parent = await selected(p, await resolveStalwartAccountIdForSession(p), input.replyToId, ['messageId', 'references']);
    const id = parent.messageId?.[0];
    if (!id || /[\r\n\0]/.test(id)) throw new MailError('Reply headers unavailable.');
    headers.inReplyTo = [id];
    headers.references = [...(parent.references || []).filter(ref => !/[\r\n\0]/.test(ref)), id].slice(-50);
  }
  let bodyText = input.bodyText;
  if (input.includeSignature) {
    const state = await fetchPersistedUserState(p.orgId, p.email);
    const signature = state.identityOverrides[fromEmail]?.htmlSignature || state.identityOverrides[p.email]?.htmlSignature;
    if (signature) bodyText += '\n\n' + plainText(signature);
  }
  // Forward only supported fields. Never accept a caller-supplied draft ID, account or attachment.
  const { to, cc, bcc, subject, sendAt, submissionId } = input;
  const message = { to, cc, bcc, subject, fromEmail, bodyText, sendAt, submissionId, ...headers };
  if (mode === 'send') {
    const result = await submitOutboundMail({ ...message, channel: 'MCP', orgId: p.orgId, actorUid: p.userId, ownerEmail: p.email,
      accountId: await resolveStalwartAccountIdForSession(p) });
    if (result.ok) return { deliveryState: result.deliveryState, submissionId: result.submissionId,
      emailId: result.emailId, failedRecipients: result.failedRecipients?.length || 0 };
    if (result.quarantined) throw new MailError('Message quarantined by organization policy.');
    throw new MailError(result.status === 429 ? 'Sending limit reached.' : 'Send failed. Check policy and delivery before retrying.');
  }
  const response = mode === 'draft' ? await saveMailDraft(p, message) : await scheduleMail(p, message, p.hash);
  const result = await response.json();
  if (!response.ok) throw new MailError(result.quarantined ? 'Message quarantined.' : 'Check sender, recipients, schedule and mail policy.');
  return mode === 'draft' ? { draftId: result.draftId } : { scheduledId: result.id, sendAt: input.sendAt };
}

export async function directory(p: Principal, query: string) {
  const data = await control('directory?' + new URLSearchParams({ domain: p.email.split('@')[1], orgId: p.orgId, viewerId: p.userId }));
  if (!data.ok || data.organization?.id !== p.orgId) throw new MailError('Directory unavailable.');
  const people = data.mailboxes.map((m: { displayName: string; primaryEmail: string; aliases: string[] }) =>
    ({ name: m.displayName, email: m.primaryEmail, aliases: m.aliases, type: 'member' }));
  const groups = data.groups.map((g: { name: string; groupEmail: string }) => ({ name: g.name, email: g.groupEmail, type: 'group' }));
  return { matches: [...people, ...groups].filter(entry =>
    [entry.email, entry.name, ...(entry.aliases || [])].some(value => value.toLowerCase().includes(query.toLowerCase()))).slice(0, 30) };
}
