import { requireLiveMailSession } from '@/lib/live-mail-session';
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { evaluateOutboundGovernance, emitSiemAuditEvent, fetchOrgGovernancePolicy } from '@/lib/governance-engine';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import { parseSecurityDetails, parseCalendarInvite } from '@/lib/email-parsers';
import {
  callStalwartJmap as callStalwartJmapRaw,
  resolveStalwartAccountIdForSession,
  StalwartResolutionError,
} from '@/lib/mail-server-client';
import { submitOutboundMail } from '@/lib/mail-submission';
import { fetchSnoozeQueue, isPhysicalFolder, mailboxRole, moveMailMessages, snoozeDate } from '@/lib/mail-folder-actions';
import { getMailSubjectError } from '@/lib/mail-subject';

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const data = await callStalwartJmapRaw(methodCalls);
  return data.methodResponses || [];
}

const SUMMARY_EMAIL_PROPERTIES = [
  'id',
  'blobId',
  'threadId',
  'mailboxIds',
  'keywords',
  'from',
  'to',
  'cc',
  'subject',
  'preview',
  'receivedAt',
  'hasAttachment',
  'size',
  'messageId',
  'inReplyTo',
  'references',
  'header:Delivered-To:asText:all',
  'header:X-Original-To:asText:all',
  'header:List-Unsubscribe:asText',
];

const deliveryHeaders = ['Delivered-To', 'X-Original-To'];

function normalizeMailAddress(value: unknown) {
  return typeof value === 'string' ? (value.match(/<([^<>]+)>/)?.[1] || value).trim().toLowerCase() : '';
}

function originalRecipients(email: Record<string, unknown>) {
  return deliveryHeaders.flatMap(header => {
    const values = email[`header:${header}:asText:all`];
    return Array.isArray(values) ? values.map(normalizeMailAddress).filter(Boolean) : [];
  });
}

function buildMailboxMaps(mailboxes: any[]) {
  const mailboxRoleMap = new Map<string, JmapFolderRole>();
  const searchMailboxMap = new Map<string, Record<string, unknown>>();
  const folderCounts: Record<JmapFolderRole, { total: number; unread: number }> = {
    inbox: { total: 0, unread: 0 },
    starred: { total: 0, unread: 0 },
    sent: { total: 0, unread: 0 },
    drafts: { total: 0, unread: 0 },
    spam: { total: 0, unread: 0 },
    trash: { total: 0, unread: 0 },
    archive: { total: 0, unread: 0 },
    snoozed: { total: 0, unread: 0 },
  };

  for (const mb of mailboxes) {
    if (!mb?.id) continue;
    const role = (mb.role || '').toLowerCase();
    const name = (mb.name || '').toLowerCase();
    if (role) searchMailboxMap.set(role, { inMailbox: String(mb.id) });
    if (name) searchMailboxMap.set(name, { inMailbox: String(mb.id) });

    const mapped = mailboxRole(mb);
    if (!mapped) continue;
    mailboxRoleMap.set(String(mb.id), mapped);
    folderCounts[mapped].total += Number(mb.totalEmails || 0);
    folderCounts[mapped].unread += Number(mb.unreadEmails || 0);
  }

  const folderFilters = new Map<JmapFolderRole, Record<string, unknown>>();
  for (const folder of Object.keys(folderCounts) as JmapFolderRole[]) {
    const conditions = [...mailboxRoleMap].filter(([, role]) => role === folder).map(([id]) => ({ inMailbox: id }));
    if (!conditions.length) continue;
    const filter = conditions.length === 1 ? conditions[0] : { operator: 'OR', conditions };
    folderFilters.set(folder, filter);
    searchMailboxMap.set(folder, filter);
    if (folder === 'spam') searchMailboxMap.set('junk', filter);
  }
  return { mailboxRoleMap, folderFilters, searchMailboxMap, folderCounts };
}

function mapRawJmapEmail(
  e: any,
  session: any,
  mailboxRoleMap: Map<string, JmapFolderRole>,
  isSummaryOnly: boolean,
  threadCounts?: Map<string, number>
): JmapEmail {
  let folder: JmapFolderRole = 'inbox';
  let isInSent = false;
  if (e.mailboxIds && typeof e.mailboxIds === 'object') {
    const roles = Object.entries(e.mailboxIds)
      .filter(([, isPresent]) => isPresent === true)
      .map(([mbId]) => mailboxRoleMap.get(mbId))
      .filter((r): r is JmapFolderRole => Boolean(r));

    isInSent = roles.includes('sent');
    if (roles.includes('trash')) folder = 'trash';
    else if (roles.includes('spam')) folder = 'spam';
    else if (roles.includes('snoozed')) folder = 'snoozed';
    else if (roles.includes('archive')) folder = 'archive';
    else if (roles.includes('drafts')) folder = 'drafts';
    else if (roles.includes('inbox')) folder = 'inbox';
    else if (isInSent) folder = 'sent';
    else if (roles.length > 0) folder = roles[0];
  }

  let bodyTruncated = false;
  const getBodyParts = (parts: unknown) => Array.isArray(parts)
    ? parts.flatMap((part) => {
        const value = part?.partId ? e.bodyValues?.[part.partId] : undefined;
        if (value?.isTruncated === true) bodyTruncated = true;
        return typeof value?.value === 'string' && value.value ? [value.value] : [];
      }) : [];
  const bodyText = isSummaryOnly ? e.preview || '' : getBodyParts(e.textBody).join('\n\n');
  const bodyHtml = isSummaryOnly ? '' : getBodyParts(e.htmlBody).join('\n');

  const rawFromEmail = (e.from?.[0]?.email || '').trim();
  const fromAddress = { name: e.from?.[0]?.name || rawFromEmail || 'Unknown', email: rawFromEmail };

  const toAddresses = Array.isArray(e.to)
    ? e.to.map((t: any) => ({ name: t.name || t.email, email: t.email }))
    : folder === 'drafts'
      ? []
      : [{ name: session.email.split('@')[0], email: session.email }];

  const replyToAddresses = Array.isArray(e.replyTo)
    ? e.replyTo
        .filter((r: any) => typeof r?.email === 'string' && r.email.trim())
        .map((r: any) => ({ name: r.name || r.email, email: r.email.trim() }))
    : undefined;

  const ccAddresses = Array.isArray(e.cc)
    ? e.cc.map((c: any) => ({ name: c.name || c.email, email: c.email }))
    : undefined;

  const bccAddresses = Array.isArray(e.bcc)
    ? e.bcc.map((b: any) => ({ name: b.name || b.email, email: b.email }))
    : undefined;

  let targetDelivered = folder === 'drafts' ? '' : session.email;
  if (folder === 'sent' || folder === 'drafts') {
    targetDelivered = toAddresses[0]?.email || '';
  } else {
    const sessionAliasesAndShared = new Set([
      ...(session.aliases || []),
      ...(session.sharedMailboxes || []).map((grant: { email: string }) => grant.email),
    ].map(normalizeMailAddress));
    const recipients = [...originalRecipients(e), ...toAddresses.concat(ccAddresses || []).map((recipient: { email: string }) => normalizeMailAddress(recipient.email))];
    const matchedAddress = recipients.find(address => sessionAliasesAndShared.has(address));
    if (matchedAddress) {
      targetDelivered = matchedAddress;
    } else if (toAddresses[0]?.email && toAddresses[0].email.includes('@')) {
      targetDelivered = toAddresses[0].email.toLowerCase();
    }
  }

  const parsedAttachments = !isSummaryOnly && Array.isArray(e.attachments)
    ? e.attachments
        .filter((att: any) => att && att.blobId)
        .map((att: any) => ({
          blobId: String(att.blobId),
          sourceMessageId: String(e.id),
          name: String(att.name || 'attachment'),
          type: String(att.type || 'application/octet-stream'),
          size: Number(att.size || 0),
          ...(att.cid ? { cid: String(att.cid) } : {}),
          disposition: att.disposition === 'inline' ? 'inline' : 'attachment',
        }))
    : [];

  const rawHeaders = !isSummaryOnly && Array.isArray(e.headers) ? e.headers : [];
  const correlationHeader = folder === 'sent' ? rawHeaders.find((header: any) =>
    String(header?.name || '').toLowerCase() === 'x-revlet-submission'
  )?.value : undefined;
  const revletSubmissionId = typeof correlationHeader === 'string'
    ? correlationHeader.trim().match(/^(?:v2\.[a-zA-Z0-9_-]{1,128}\.)?([a-zA-Z0-9_-]{1,128})\.[a-f0-9]{64}$/)?.[1]
    : undefined;
  const listUnsubHeader = rawHeaders.find(
    (h: any) => typeof h?.name === 'string' && h.name.toLowerCase() === 'list-unsubscribe'
  );
  const listUnsubscribe = typeof e['header:List-Unsubscribe:asText'] === 'string'
    ? e['header:List-Unsubscribe:asText']
    : typeof listUnsubHeader?.value === 'string' ? listUnsubHeader.value.trim() : undefined;
  const mdnHeader = rawHeaders.find(
    (h: any) => typeof h?.name === 'string' && h.name.toLowerCase() === 'disposition-notification-to'
  );
  const mdnRaw = mdnHeader?.value ? String(mdnHeader.value).trim() : '';
  const mdnMatch = mdnRaw.match(/<([^>]+)>/) || mdnRaw.match(/([^\s<>]+@[^\s<>]+)/);
  const dispositionNotificationTo = mdnMatch ? mdnMatch[1].trim() : undefined;
  const readReceiptSent = Boolean(e.keywords?.$mdnsent);
  const lowerSubj = String(e.subject || '').toLowerCase();
  const lowerFrom = String(fromAddress.email || '').toLowerCase();
  const category: JmapEmail['category'] = listUnsubscribe ||
    /\b(sale|discount|offer|promo|newsletter|deal|unsubscribe)\b/.test(lowerSubj)
    ? 'promotions'
    : /\b(noreply|no-reply|notifications|billing|invoice|receipt|alerts)\b/.test(lowerFrom) ||
      /\b(invoice|receipt|statement|verification|otp|security alert|password)\b/.test(lowerSubj)
      ? 'updates'
      : 'primary';

  const threadId = e.threadId || e.id;
  const threadMessageCount = threadCounts?.get(threadId);

  return {
    id: e.id,
    blobId: e.blobId ? String(e.blobId) : undefined,
    threadId,
    mailboxId: session.userId,
    orgId: session.orgId,
    folder,
    isInSent,
    snoozedUntil: folder === 'snoozed' ? snoozeDate(e.keywords) : null,
    category,
    listUnsubscribe,
    ...(dispositionNotificationTo ? { dispositionNotificationTo } : {}),
    ...(readReceiptSent ? { readReceiptSent } : {}),
    from: fromAddress,
    ...(replyToAddresses?.length ? { replyTo: replyToAddresses } : {}),
    to: toAddresses,
    cc: ccAddresses,
    bcc: bccAddresses,
    deliveredTo: targetDelivered,
    aliasBadge: null,
    subject: e.subject || '(No Subject)',
    snippet: (e.preview || bodyText || '').slice(0, 140),
    bodyText,
    bodyHtml,
    bodyTruncated,
    receivedAt: e.receivedAt || new Date().toISOString(),
    isUnread: e.keywords?.$seen !== true,
    isFlagged: e.keywords?.$flagged === true,
    hasAttachment: Boolean(e.hasAttachment || parsedAttachments.length > 0),
    attachments: parsedAttachments,
    sizeBytes: e.size || 1024,
    isSummaryOnly,
    ...(typeof threadMessageCount === 'number' ? { threadMessageCount } : {}),
    calendarInvite: isSummaryOnly ? null : parseCalendarInvite(e.attachments, bodyText, bodyHtml),
    securityDetails: isSummaryOnly
      ? undefined
      : parseSecurityDetails(e.headers || e['header:Authentication-Results:asRaw']),
    headers: {
      messageId: e.messageId?.[0] || '',
      inReplyTo: Array.isArray(e.inReplyTo) ? e.inReplyTo : [],
      references: Array.isArray(e.references) ? e.references : [],
      ...(revletSubmissionId ? { revletSubmissionId } : {}),
    },
  };
}

/**
 * GET /api/mail/emails
 * - Folder list mode (default): returns up to 50 conversation summaries for the selected folder + Mailbox/get counters.
 * - Thread/message detail mode (?threadId=... or ?id=...): fetches full text/HTML bodies, attachments, and security headers.
 * - Delta sync mode (?sinceState=...): returns JMAP Email/changes (created/updated/destroyed) by ID.
 */
export async function GET(req: NextRequest) {
  const requestUrl = new URL(req.url);
  const sharedMailbox = requestUrl.searchParams.get('sharedMailbox')?.trim().toLowerCase();
  const deliveryAddress = requestUrl.searchParams.get('deliveryAddress')?.trim().toLowerCase();
  const addressFilter = sharedMailbox || deliveryAddress;
  if (deliveryAddress && (sharedMailbox || !/^[^\s<>@]+@[^\s<>@]+$/.test(deliveryAddress)
    || deliveryAddress.length > 320 || ['id', 'threadId', 'sinceState'].some(key => requestUrl.searchParams.has(key)))) {
    return NextResponse.json({ ok: false, error: 'Invalid mailbox address filter.' }, { status: 400 });
  }
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  if (sharedMailbox && (!session.sharedMailboxes?.some(grant =>
    typeof grant.email === 'string' && grant.email.toLowerCase() === sharedMailbox && ['READ_ONLY', 'FULL_ACCESS'].includes(grant.accessLevel)
  ) || requestUrl.searchParams.has('id') || requestUrl.searchParams.has('threadId') || requestUrl.searchParams.has('sinceState'))) {
    return NextResponse.json({ ok: false, error: 'Shared mailbox access is unavailable.' }, { status: 403 });
  }

  try {
    const accountId = await resolveStalwartAccountIdForSession(session);

function parseMailSearch(query: string, mailboxNames: Map<string, Record<string, unknown>>, self: string) {
  const conditions: Record<string, unknown>[] = [];
  const filenames: string[] = [];
  const text: string[] = [];
  let scope = '';
  const tokens = query.match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  const invalid = (error: string) => ({ error });
  for (const token of tokens) {
    const parsed = /^(-?)(from|to|cc|bcc|subject|filename|size|has|is|before|after|in):(?:"([^"]*)"|([^"]+))$/i.exec(token);
    if (!parsed) {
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
    } else if (['from', 'to', 'cc', 'bcc', 'subject'].includes(key)) {
      condition = { [key]: key !== 'subject' && lower === 'me' ? self : value };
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

    const url = new URL(req.url);
    const singleId = (url.searchParams.get('id') || '').trim();
    const threadIdParam = (url.searchParams.get('threadId') || '').trim();
    const sinceState = (url.searchParams.get('sinceState') || '').trim();
    const queryState = url.searchParams.get('queryState');
    const requestedFolder = (url.searchParams.get('folder') || '').toLowerCase().trim();
    const rawFolder = requestedFolder === 'junk' ? 'spam' : requestedFolder;
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length > 2048) return NextResponse.json({ ok: false, error: 'Search query is too long.' }, { status: 400 });
    const modeParam = (url.searchParams.get('mode') || '').toLowerCase().trim();
    const collapseThreadsParam = url.searchParams.get('collapseThreads');
    const position = Math.max(0, Number.parseInt(url.searchParams.get('position') || '0', 10) || 0);
    const defaultLimit = rawFolder === 'all' && !q ? 100 : 50;
    const limit = Math.min(modeParam === 'full' ? 25 : 250, Math.max(10, Number.parseInt(url.searchParams.get('limit') || String(defaultLimit), 10) || defaultLimit));

    // Fetch lightweight Mailbox/get metadata (role -> id + sidebar counters)
    const mbOnlyRes = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null, properties: ['id', 'name', 'role', 'parentId', 'totalEmails', 'unreadEmails'] }, 'mb'],
      ...(!sinceState && !singleId && !threadIdParam
        ? [['Email/get', { accountId, ids: [], properties: ['id'] }, 'checkpoint'] as [string, Record<string, unknown>, string]]
        : []),
    ]);
    const mailboxes: any[] | undefined = mbOnlyRes.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1]?.list;
    if (!Array.isArray(mailboxes)) {
      return NextResponse.json({ ok: false, error: 'Could not load mail folders.' }, { status: 502 });
    }
    // Start from the state observed before querying IDs, so mail arriving during
    // the query will still appear in the next Email/changes response.
    const checkpoint = mbOnlyRes.find((r: any) => r[0] === 'Email/get' && r[2] === 'checkpoint')?.[1]?.state;
    const { mailboxRoleMap, folderFilters, searchMailboxMap, folderCounts } = buildMailboxMaps(mailboxes);

    // 1. On-demand full thread or single message fetch (preserves reading, printing, export)
    if (threadIdParam || singleId) {
      const detailCalls: [string, Record<string, unknown>, string][] = threadIdParam
        ? [
            ['Thread/get', { accountId, ids: [threadIdParam] }, 'th'],
            [
              'Email/get',
              {
                accountId,
                '#ids': { resultOf: 'th', name: 'Thread/get', path: '/list/*/emailIds' },
                fetchTextBodyValues: true,
                fetchHTMLBodyValues: true,
                maxBodyValueBytes: 128 * 1024,
              },
              'g',
            ],
          ]
        : [
            [
              'Email/get',
              {
                accountId,
                ids: [singleId],
                fetchTextBodyValues: true,
                fetchHTMLBodyValues: true,
                maxBodyValueBytes: 128 * 1024,
              },
              'g',
            ],
          ];

      const detailRes = await callStalwartJmap(detailCalls);
      const getResponse = detailRes.find((r: any) => r[0] === 'Email/get' && r[2] === 'g')?.[1];
      if (!Array.isArray(getResponse?.list)) {
        return NextResponse.json({ ok: false, error: 'Could not load the selected message.' }, { status: 502 });
      }
      const rawEmails: any[] = getResponse.list;
      const fullEmails = rawEmails
        .map((e: any) => mapRawJmapEmail(e, session, mailboxRoleMap, false))
        .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());

      return NextResponse.json({
        ok: true,
        emails: fullEmails,
        total: fullEmails.length,
        position: 0,
        hasMore: false,
        state: typeof checkpoint === 'string' ? checkpoint : null,
        folderCounts,
        mode: 'full',
      });
    }

    // 2. Delta sync mode via JMAP Email/changes
    if (sinceState) {
      const changesRes = await callStalwartJmap([
        ['Email/changes', { accountId, sinceState, maxChanges: 100 }, 'ch'],
      ]);
      const chError = changesRes.find((r: any) => r[0] === 'error' && r[2] === 'ch')?.[1];
      const chBody = changesRes.find((r: any) => r[0] === 'Email/changes' && r[2] === 'ch')?.[1];

      if (chError || !chBody || chBody.hasMoreChanges) {
        return NextResponse.json({
          ok: true,
          delta: true,
          needsFullRefresh: true,
          state: typeof chBody?.newState === 'string' ? chBody.newState : null,
          folderCounts,
        });
      }

      const createdIds: string[] = Array.isArray(chBody.created) ? chBody.created : [];
      const updatedIds: string[] = Array.isArray(chBody.updated) ? chBody.updated : [];
      const destroyedIds: string[] = Array.isArray(chBody.destroyed) ? chBody.destroyed : [];
      const fetchIds = Array.from(new Set([...createdIds, ...updatedIds]));

      let changedEmails: JmapEmail[] = [];
      if (fetchIds.length > 0) {
        const fetchRes = await callStalwartJmap([
          [
            'Email/get',
            {
              accountId,
              ids: fetchIds,
              properties: SUMMARY_EMAIL_PROPERTIES,
              fetchTextBodyValues: false,
              fetchHTMLBodyValues: false,
            },
            'g',
          ],
          [
            'Thread/get',
            {
              accountId,
              '#ids': { resultOf: 'g', name: 'Email/get', path: '/list/*/threadId' },
            },
            'th',
          ],
        ]);
        const rawList: any[] | undefined = fetchRes.find((r: any) => r[0] === 'Email/get' && r[2] === 'g')?.[1]?.list;
        if (!Array.isArray(rawList) || !fetchIds.every(id => rawList.some(email => email.id === id))) {
          return NextResponse.json({ ok: true, delta: true, needsFullRefresh: true, folderCounts });
        }
        const threadList: any[] = fetchRes.find((r: any) => r[0] === 'Thread/get' && r[2] === 'th')?.[1]?.list || [];
        const threadCountMap = new Map<string, number>();
        for (const t of threadList) {
          if (t?.id && Array.isArray(t.emailIds)) {
            threadCountMap.set(String(t.id), t.emailIds.length);
          }
        }
        changedEmails = rawList.map((e: any) =>
          mapRawJmapEmail(e, session, mailboxRoleMap, true, threadCountMap)
        );
      }

      const createdSet = new Set(createdIds);
      return NextResponse.json({
        ok: true,
        delta: true,
        needsFullRefresh: false,
        state: typeof chBody.newState === 'string' ? chBody.newState : sinceState,
        created: changedEmails.filter((e) => createdSet.has(e.id)),
        updated: changedEmails.filter((e) => !createdSet.has(e.id)),
        destroyed: destroyedIds,
        folderCounts,
      });
    }

    // 3. Fast folder-scoped summary query (defaults to 50 conversation summaries for inbox)
    const isSummaryMode = modeParam !== 'full';
    const effectiveFolder = rawFolder || (q || addressFilter ? 'all' : 'inbox');
    const search = parseMailSearch(q, searchMailboxMap, session.email);
    if ('error' in search) return NextResponse.json({ ok: false, error: search.error }, { status: 400 });
    const { scope: searchScope, filenames: exactFilenames } = search;
    const collapseThreads =
      !addressFilter && !exactFilenames.length && !['drafts', 'trash', 'spam', 'junk'].includes(searchScope || effectiveFolder)
      && (collapseThreadsParam === null ? !q : collapseThreadsParam !== 'false');
    const hiddenFolderConditions = [...mailboxRoleMap]
      .filter(([, role]) => role === 'spam' || role === 'trash')
      .map(([id]) => ({ operator: 'NOT', conditions: [{ inMailbox: id }] }));

    let folderFilter: Record<string, unknown> | undefined;
    if (effectiveFolder === 'starred') {
      folderFilter = { hasKeyword: '$flagged' };
    } else if (effectiveFolder !== 'all') {
      folderFilter = folderFilters.get(effectiveFolder as JmapFolderRole);
      if (!folderFilter) {
        // Folder doesn't exist yet on Stalwart (e.g. snoozed before first snooze)
        return NextResponse.json({
          ok: true,
          emails: [],
          total: 0,
          position: 0,
          hasMore: false,
          state: typeof checkpoint === 'string' ? checkpoint : null,
          folderCounts,
          mailboxes,
          folder: effectiveFolder,
          mode: isSummaryMode ? 'summary' : 'full',
        });
      }
    }

    const conditions = [...search.conditions];
    if (addressFilter) conditions.push({
      operator: 'OR',
      conditions: [
        { to: addressFilter }, { cc: addressFilter }, { bcc: addressFilter }, { from: addressFilter },
        ...deliveryHeaders.map(header => ({ header: [header, addressFilter] })),
      ],
    });
    if (folderFilter && !searchScope) conditions.push(folderFilter);
    if ((effectiveFolder === 'starred' || effectiveFolder === 'sent') && !searchScope
      || (q || addressFilter) && (!searchScope || searchScope === 'all' || searchScope === 'starred')) {
      conditions.push(...hiddenFolderConditions);
    }
    const jmapFilter = conditions.length > 1 ? { operator: 'AND', conditions } : conditions[0];

    const queryCalls: [string, Record<string, unknown>, string][] = [
      [
        'Email/query',
        {
          accountId,
          ...(jmapFilter ? { filter: jmapFilter } : {}),
          sort: [{ property: 'receivedAt', isAscending: false }],
          collapseThreads,
          position,
          limit,
          ...(isSummaryMode || q || effectiveFolder === 'starred' ? { calculateTotal: true } : {}),
        },
        'q',
      ],
      [
        'Email/get',
        {
          accountId,
          '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' },
          ...(isSummaryMode
            ? {
                properties: [
                  ...SUMMARY_EMAIL_PROPERTIES,
                  ...(exactFilenames.length ? ['attachments'] : []),
                  ...(addressFilter ? ['bcc'] : []),
                ],
                fetchTextBodyValues: false,
                fetchHTMLBodyValues: false,
              }
            : {
                fetchTextBodyValues: true,
                fetchHTMLBodyValues: true,
                maxBodyValueBytes: 128 * 1024,
              }),
        },
        'g',
      ],
    ];

    if (isSummaryMode) {
      queryCalls.push([
        'Thread/get',
        {
          accountId,
          '#ids': { resultOf: 'g', name: 'Email/get', path: '/list/*/threadId' },
        },
        'th',
      ]);
    }

    let responses = await callStalwartJmap(queryCalls);
    let qResponse = responses.find((r: any) => r[0] === 'Email/query' && r[2] === 'q')?.[1];
    let getResponse = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'g')?.[1];
    let threadResponse = responses.find((r: any) => r[0] === 'Thread/get' && r[2] === 'th')?.[1];

    if (Array.isArray(qResponse?.ids) && !Array.isArray(getResponse?.list) && isSummaryMode) {
      const errDetail = responses.find((r: any) => r[0] === 'error' && r[2] === 'g')?.[1];
      console.error('[GET /api/mail/emails] Summary Email/get failed, retrying with core properties:', errDetail);
      const coreProps = SUMMARY_EMAIL_PROPERTIES.filter((p) => !p.startsWith('header:'));
      const retryCalls = queryCalls.map((call) =>
        call[2] === 'g'
          ? [call[0], { ...call[1], properties: coreProps }, call[2]] as [string, Record<string, unknown>, string]
          : call
      );
      responses = await callStalwartJmap(retryCalls);
      qResponse = responses.find((r: any) => r[0] === 'Email/query' && r[2] === 'q')?.[1];
      getResponse = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'g')?.[1];
      threadResponse = responses.find((r: any) => r[0] === 'Thread/get' && r[2] === 'th')?.[1];
    }

    if (!Array.isArray(qResponse?.ids) || !Array.isArray(getResponse?.list)) {
      console.error('[GET /api/mail/emails] JMAP query/get failed:', JSON.stringify(responses.filter((r: any) => r[0] === 'error')));
      return NextResponse.json({ ok: false, error: 'Could not load this page of mail.' }, { status: 502 });
    }
    if (position > 0 && queryState && queryState !== qResponse.queryState) {
      return NextResponse.json({ ok: false, needsFullRefresh: true }, { status: 409 });
    }
    const nextPosition = position + qResponse.ids.length;

    const rawEmails: any[] = getResponse.list.filter((email: any) => {
      if (!exactFilenames.every(filename => Array.isArray(email.attachments) &&
        email.attachments.some((part: any) => String(part.name || '').toLowerCase() === filename))) return false;
      if (!addressFilter) return true;
      const addresses = [email.from, email.to, email.cc, email.bcc].flatMap(list =>
        Array.isArray(list) ? list.map(item => item?.email) : []);
      return [...addresses.map(normalizeMailAddress), ...originalRecipients(email)].includes(addressFilter);
    });
    const threadCountMap = new Map<string, number>();
    if (Array.isArray(threadResponse?.list)) {
      for (const t of threadResponse.list) {
        if (t?.id && Array.isArray(t.emailIds)) {
          threadCountMap.set(String(t.id), t.emailIds.length);
        }
      }
    }

    const liveEmails: JmapEmail[] = rawEmails.map((e: any) =>
      mapRawJmapEmail(e, session, mailboxRoleMap, isSummaryMode, threadCountMap)
    );

    const folderTotal =
      effectiveFolder in folderCounts
        ? folderCounts[effectiveFolder as JmapFolderRole].total
        : 0;
    const totalCount: number =
      typeof qResponse?.total === 'number'
        ? qResponse.total
        : folderTotal > 0
          ? folderTotal
          : liveEmails.length;

    return NextResponse.json({
      ok: true,
      emails: liveEmails,
      total: totalCount,
      position,
      nextPosition,
      totalIsExact: !sharedMailbox && !exactFilenames.length && typeof qResponse.total === 'number',
      hasMore:
        qResponse.ids.length > 0 && (typeof qResponse.total === 'number'
          ? nextPosition < qResponse.total
          : qResponse.ids.length >= limit),
      state: typeof checkpoint === 'string' ? checkpoint : null,
      queryState: typeof qResponse.queryState === 'string' ? qResponse.queryState : null,
      folderCounts,
      mailboxes,
      folder: effectiveFolder,
      mode: isSummaryMode ? 'summary' : 'full',
    });
  } catch (err: any) {
    if (err instanceof StalwartResolutionError) {
      return NextResponse.json(
        { ok: false, retryable: err.retryable, error: err.message },
        { status: err.status }
      );
    }
    console.error('[GET /api/mail/emails] Error:', err);
    return NextResponse.json(
      { ok: false, retryable: true, error: 'Failed to fetch messages from mail server' },
      { status: 503 }
    );
  }
}

/**
 * PATCH /api/mail/emails
 * Mutates email state (star, read/unread, move to folder) via Stalwart JMAP Email/set.
 * Supports single emailId or batch emailIds.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const rawIds = Array.isArray(body.emailIds)
      ? body.emailIds
      : body.emailId
      ? [body.emailId]
      : [];
    if (rawIds.length === 0 || rawIds.length > 250 || !rawIds.every((id: unknown): id is string =>
      typeof id === 'string' && /^[A-Za-z0-9_-]{1,255}$/.test(id))) {
      return NextResponse.json({ ok: false, error: 'Select between 1 and 250 valid messages.' }, { status: 400 });
    }
    const emailIds = [...new Set<string>(rawIds)];

    const { action } = body;
    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Shared mail is presented from the delegate's account. Authorize using
    // live delegate grants and the stored envelope-facing headers.
    if (!Array.isArray(session.sharedMailboxes) || !Array.isArray(session.sharedMailboxAddresses)) {
      return NextResponse.json({ ok: false, error: 'Mailbox permissions could not be verified.' }, { status: 503 });
    }
    const grants = new Map<string, string>(
      session.sharedMailboxes
        .map(mailbox => [String(mailbox.email).toLowerCase(), String(mailbox.accessLevel)])
    );
    const sharedAddresses = new Set(session.sharedMailboxAddresses);
    const sharedRecipients = new Set<string>();
    if (sharedAddresses.size) {
      const response = await callStalwartJmap([['Email/get', {
        accountId, ids: emailIds, properties: ['id', 'to', 'cc', 'bcc', 'header:Delivered-To:asText:all', 'header:X-Original-To:asText:all'],
      }, 'permissions']]);
      const permissionData = response.find(([name, , tag]: any) => name === 'Email/get' && tag === 'permissions')?.[1];
      const messages = permissionData?.list;
      if (permissionData?.accountId !== accountId || !Array.isArray(messages)
        || messages.length !== emailIds.length || new Set(messages.map(message => message?.id)).size !== emailIds.length
        || messages.some(message => !emailIds.includes(message?.id)))
        return NextResponse.json({ ok: false, error: 'Could not verify selected messages.' }, { status: 404 });
      for (const message of messages) {
        const addresses = [
          ...[message.to, message.cc, message.bcc].flatMap(list => Array.isArray(list) ? list.map(item => item.email) : []),
          ...['header:Delivered-To:asText:all', 'header:X-Original-To:asText:all']
            .flatMap(key => Array.isArray(message[key]) ? message[key] : []),
        ];
        for (const address of addresses) {
          const raw = String(address).trim();
          const email = (raw.match(/<([^<>]+)>/)?.[1] || raw).trim().toLowerCase();
          if (!sharedAddresses.has(email)) continue;
          if (grants.get(email) !== 'FULL_ACCESS')
            return NextResponse.json({ ok: false, error: 'Full access is required to change shared mailbox messages.' }, { status: 403 });
          sharedRecipients.add(email);
        }
      }
    }

    if (action === 'destroy') {
      const policy = await fetchOrgGovernancePolicy(session.orgId, { fresh: true });
      if (!policy) return NextResponse.json({ ok: false, error: 'Retention policy unavailable.' }, { status: 503 });
      const addresses = new Set([session.email, ...(Array.isArray(session.aliases) ? session.aliases : []), ...sharedRecipients].map(email => email.toLowerCase()));
      if (policy.legalHolds.some(hold => hold.status.toLowerCase() === 'active' &&
        (hold.holdAllMailboxes || !hold.custodianEmails?.length || hold.custodianEmails.some(email => email === '*' || addresses.has(email.toLowerCase()))))) {
        return NextResponse.json({ ok: false, error: 'This mailbox is under legal hold.' }, { status: 403 });
      }
      const destroyRes = await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            destroy: emailIds,
          },
          '0',
        ],
      ]);
      const setPayload = destroyRes.find(([name, , tag]: any) => name === 'Email/set' && tag === '0')?.[1];
      const destroyed = setPayload?.accountId === accountId && Array.isArray(setPayload.destroyed) ? setPayload.destroyed : [];
      const updatedIds = emailIds.filter(id => destroyed.includes(id));
      const ok = updatedIds.length === emailIds.length;
      return NextResponse.json({ ok, updatedIds, ...(ok ? {} : { error: 'Could not delete all selected messages.' }) }, { status: ok ? 200 : 409 });
    }

    if (action === 'send_read_receipt') {
      if (emailIds.length !== 1) return NextResponse.json({ ok: false }, { status: 400 });
      const [id] = emailIds;
      const source = await callStalwartJmap([['Email/get', {
        accountId, ids: [id], properties: ['id', 'headers', 'from', 'subject', 'keywords'],
      }, 'receiptSource']]);
      const message = source.find(([name, , tag]: any) => name === 'Email/get' && tag === 'receiptSource')?.[1]?.list?.[0];
      const header = message?.headers?.find((item: any) => item.name?.toLowerCase() === 'disposition-notification-to')?.value;
      const addresses = typeof header === 'string' ? header.trim().match(/^(?:[^<>]*<)?([^\s<>@,;]+@[^\s<>@,;]+)>?$/) : null;
      const recipient = addresses?.[1]?.toLowerCase();
      if (!recipient || recipient !== message?.from?.[0]?.email?.toLowerCase() || message.keywords?.$mdnsent)
        return NextResponse.json({ ok: false, error: 'No eligible read receipt request.' }, { status: 400 });
      const result = await submitOutboundMail({
        accountId, orgId: session.orgId, actorUid: session.userId, ownerEmail: session.email,
        fromEmail: session.email, to: [recipient], subject: `Read: ${String(message.subject || '(no subject)').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 494)}`,
        bodyText: 'Your message was displayed.', submissionId: `mdn-${createHash('sha256').update(JSON.stringify([session.userId, id])).digest('hex')}`,
      });
      if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
      const mark = await callStalwartJmap([['Email/set', { accountId, update: { [id]: { 'keywords/$mdnsent': true } } }, 'receiptMark']]);
      const updated = mark.find(([name, , tag]: any) => name === 'Email/set' && tag === 'receiptMark')?.[1]?.updated;
      if (!Object.hasOwn(updated || {}, id))
        return NextResponse.json({ ok: false, error: 'Receipt sent, but its status could not be saved.' }, { status: 502 });
      return NextResponse.json({ ok: true });
    }

    const updatePatch: Record<string, unknown> = {};

    if (action === 'read') {
      updatePatch['keywords/$seen'] = true;
    } else if (action === 'unread') {
      updatePatch['keywords/$seen'] = null;
    } else if (action === 'dismiss_read_receipt') {
      updatePatch['keywords/$mdnsent'] = true;
    } else if (action === 'star') {
      updatePatch['keywords/$flagged'] = true;
    } else if (action === 'unstar') {
      updatePatch['keywords/$flagged'] = null;
    } else if (action === 'move') {
      const folder = body.folder === 'junk' ? 'spam' : body.folder;
      if (typeof folder !== 'string' || !isPhysicalFolder(folder)) {
        return NextResponse.json({ ok: false, error: 'Choose a folder.' }, { status: 400 });
      }
      let until: number | undefined;
      if (folder === 'snoozed') {
        until = typeof body.until === 'string' ? Date.parse(body.until) : NaN;
        const now = Date.now();
        if (!Number.isFinite(until) || until <= now || until > now + 366 * 86_400_000) {
          return NextResponse.json({ ok: false, error: 'Choose a future time within one year.' }, { status: 400 });
        }
        const queued = await fetchSnoozeQueue({
          method: 'POST',
          body: JSON.stringify({ accountId, emailIds, until }),
        });
        if (!queued.ok) throw new Error('Could not save snooze');
      }
      const { updated: updatedIds } = await moveMailMessages({ accountId, ids: emailIds, folder, until });
      const ok = updatedIds.length === emailIds.length;
      return NextResponse.json({ ok, updatedIds, ...(ok ? {} : { error: 'Could not move all selected messages.' }) }, { status: ok ? 200 : 409 });
    } else {
      return NextResponse.json({ ok: false, error: 'Choose a message action.' }, { status: 400 });
    }

    const update = Object.fromEntries(emailIds.map((id) => [id, updatePatch]));
    const response = await callStalwartJmap([['Email/set', { accountId, update }, 'update']]);
    const result = response.find(([name, , tag]: any) => name === 'Email/set' && tag === 'update')?.[1];
    const updatedIds = result?.accountId === accountId
      ? emailIds.filter(id => Object.hasOwn(result.updated || {}, id))
      : [];
    const ok = updatedIds.length === emailIds.length;
    return NextResponse.json({ ok, updatedIds, ...(ok ? {} : { error: 'Could not update all selected messages.' }) }, { status: ok ? 200 : 409 });
  } catch (err: any) {
    console.error('[PATCH /api/mail/emails] Error:', err);
    return NextResponse.json({ ok: false, error: 'Could not update messages. Try again.' }, { status: 500 });
  }
}

function extractEmail(raw: string): string {
  if (typeof raw !== 'string') return '';
  const match =
    raw.match(/<([^>]+)>/) ||
    raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (match) return match[1].trim().toLowerCase();
  return raw.replace(/^[<"'\s]+|[>"'\s]+$/g, '').trim().toLowerCase();
}

/**
 * POST /api/mail/emails
 * Creates an email in the user's Sent mailbox and submits it for delivery via Stalwart JMAP
 * (Email/set + EmailSubmission/set).
 */
export async function POST(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const subject = typeof body.subject === 'string' ? body.subject : '';
    const subjectError = getMailSubjectError(subject);
    if (subjectError) {
      return NextResponse.json({ ok: false, error: subjectError }, { status: 400 });
    }
    const rawTo: string[] = Array.isArray(body.to) ? body.to : [];
    const rawCc: string[] = Array.isArray(body.cc) ? body.cc : [];
    const rawBcc: string[] = Array.isArray(body.bcc) ? body.bcc : [];

    const cleanTo = Array.from(
      new Set(rawTo.map(extractEmail).filter((e) => e.includes('@')))
    );
    const cleanCc = Array.from(
      new Set(rawCc.map(extractEmail).filter((e) => e.includes('@')))
    );
    const cleanBcc = Array.from(
      new Set(rawBcc.map(extractEmail).filter((e) => e.includes('@')))
    );

    if (cleanTo.length + cleanCc.length + cleanBcc.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'At least one valid recipient email address (To, Cc, or Bcc) is required.' },
        { status: 400 }
      );
    }

    const requestedFrom =
      typeof body.fromEmail === 'string' && body.fromEmail.trim()
        ? body.fromEmail.trim().toLowerCase()
        : session.email.toLowerCase();
    const senderName =
      (typeof body.fromName === 'string' && body.fromName.trim()) ||
      session.email.split('@')[0] ||
      requestedFrom.split('@')[0];

    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json(
        { ok: false, error: `Mailbox (${session.email}) not found on mail server.` },
        { status: 404 }
      );
    }

    const result = await submitOutboundMail({
      orgId: session.orgId,
      actorUid: session.userId,
      ownerEmail: session.email,
      accountId,
      fromEmail: requestedFrom,
      fromName: senderName,
      to: cleanTo,
      cc: cleanCc,
      bcc: cleanBcc,
      subject,
      bodyText: typeof body.bodyText === 'string' ? body.bodyText : '',
      bodyHtml: typeof body.bodyHtml === 'string' ? body.bodyHtml : '',
      inReplyTo: Array.isArray(body.inReplyTo) ? body.inReplyTo : [],
      references: Array.isArray(body.references) ? body.references : [],
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
      requestReadReceipt: Boolean(body.requestReadReceipt),
      submissionId: typeof body.submissionId === 'string' ? body.submissionId : undefined,
      draftId: typeof body.draftId === 'string' ? body.draftId : null,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result.error || 'Failed to send email',
          deliveryState: result.deliveryState,
          recipientStatus: result.recipientStatus,
          failedRecipients: result.failedRecipients,
        },
        { status: result.status || 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      emailId: result.emailId,
      threadId: result.threadId,
      submissionId: result.submissionId,
      deliveryState: result.deliveryState,
      smtpMessage: result.smtpMessage,
      recipientStatus: result.recipientStatus,
      ...(result.failedRecipients ? { failedRecipients: result.failedRecipients } : {}),
    });
  } catch (err: any) {
    console.error('[POST /api/mail/emails] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to send email' },
      { status: 500 }
    );
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
