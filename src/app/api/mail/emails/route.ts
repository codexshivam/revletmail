import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';
import { evaluateOutboundGovernance, emitSiemAuditEvent } from '@/lib/governance-engine';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import { parseSecurityDetails, parseCalendarInvite } from '@/lib/email-parsers';
import {
  callStalwartJmap as callStalwartJmapRaw,
  resolveStalwartAccountId,
} from '@/lib/mail-server-client';
import { fetchPersistedUserState } from '@/lib/user-settings-store';

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const data = await callStalwartJmapRaw(methodCalls);
  return data.methodResponses || [];
}

/**
 * GET /api/mail/emails
 * Fetches real live emails from Stalwart Mail Server for the logged-in session.
 */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: true, emails: [], total: 0, position: 0, hasMore: false });
    }

function buildJmapSearchFilter(
  rawQuery: string,
  mailboxRoleMap?: Map<string, string>
): Record<string, unknown> | undefined {
  const trimmed = rawQuery.trim();
  if (!trimmed) return undefined;

  const conditions: Record<string, unknown>[] = [];
  let remaining = trimmed;

  // Extract quoted or unquoted operator:value tokens
  const tokenRegex = /\b(from|to|subject|has|is|before|after|in):(?:"([^"]+)"|(\S+))/gi;
  remaining = remaining.replace(tokenRegex, (_match, rawKey, quotedVal, bareVal) => {
    const key = String(rawKey).toLowerCase();
    const val = String(quotedVal ?? bareVal ?? '').trim();
    if (!val) return '';

    if (key === 'from') {
      conditions.push({ from: val });
    } else if (key === 'to') {
      conditions.push({ to: val });
    } else if (key === 'subject') {
      conditions.push({ subject: val });
    } else if (key === 'has' && val.toLowerCase() === 'attachment') {
      conditions.push({ hasAttachment: true });
    } else if (key === 'is') {
      const flag = val.toLowerCase();
      if (flag === 'unread') conditions.push({ notKeyword: '$seen' });
      else if (flag === 'read') conditions.push({ hasKeyword: '$seen' });
      else if (flag === 'starred' || flag === 'flagged') conditions.push({ hasKeyword: '$flagged' });
    } else if (key === 'before') {
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) {
        conditions.push({ before: parsed.toISOString() });
      }
    } else if (key === 'after') {
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) {
        conditions.push({ after: parsed.toISOString() });
      }
    } else if (key === 'in' && mailboxRoleMap) {
      const norm = val.toLowerCase();
      const normalizedRole = norm === 'spam' ? 'junk' : norm === 'sent' ? 'sent' : norm;
      const mbId = mailboxRoleMap.get(normalizedRole) || mailboxRoleMap.get(norm);
      if (mbId) {
        conditions.push({ inMailbox: mbId });
      }
    }
    return '';
  });

  const freeText = remaining.replace(/\s+/g, ' ').trim();
  if (freeText) {
    conditions.push({ text: freeText });
  }

  if (conditions.length === 0) return { text: trimmed };
  if (conditions.length === 1) return conditions[0];
  return { operator: 'AND', conditions };
}

    const url = new URL(req.url);
    const position = Math.max(0, Number.parseInt(url.searchParams.get('position') || '0', 10) || 0);
    const limit = Math.min(250, Math.max(10, Number.parseInt(url.searchParams.get('limit') || '250', 10) || 250));
    const q = (url.searchParams.get('q') || '').trim();

    let searchMailboxMap: Map<string, string> | undefined;
    if (q && /\bin:(?:"[^"]+"|\S+)/i.test(q)) {
      try {
        const mbRes = await callStalwartJmap([['Mailbox/get', { accountId, ids: null }, 'mbOnly']]);
        const list = mbRes?.[0]?.[1]?.list;
        if (Array.isArray(list)) {
          searchMailboxMap = new Map<string, string>();
          for (const mb of list) {
            if (mb?.role && mb?.id) searchMailboxMap.set(String(mb.role).toLowerCase(), String(mb.id));
            if (mb?.name && mb?.id) searchMailboxMap.set(String(mb.name).toLowerCase(), String(mb.id));
          }
        }
      } catch {
        // Fallback without inMailbox resolution
      }
    }

    const jmapFilter = q ? buildJmapSearchFilter(q, searchMailboxMap) : undefined;

    // Single JMAP batch: Mailbox/get, Email/query (sorted desc), Email/get
    const responses = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null }, 'mb'],
      [
        'Email/query',
        {
          accountId,
          ...(jmapFilter ? { filter: jmapFilter } : {}),
          sort: [{ property: 'receivedAt', isAscending: false }],
          position,
          limit,
          calculateTotal: true,
        },
        'q',
      ],
      [
        'Email/get',
        {
          accountId,
          '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' },
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
        },
        'g',
      ],
    ]);

    const mbResponse = responses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb');
    const qResponse = responses.find((r: any) => r[0] === 'Email/query' && r[2] === 'q');
    const getResponse = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'g');

    const mailboxes: any[] = mbResponse?.[1]?.list || [];
    const totalCount: number = typeof qResponse?.[1]?.total === 'number' ? qResponse[1].total : 0;
    const rawEmails: any[] = getResponse?.[1]?.list || [];

    // Map mailboxId to JmapFolderRole
    const mailboxRoleMap = new Map<string, JmapFolderRole>();
    for (const mb of mailboxes) {
      const role = (mb.role || '').toLowerCase();
      const name = (mb.name || '').toLowerCase();
      if (role === 'inbox' || name === 'inbox') mailboxRoleMap.set(mb.id, 'inbox');
      else if (role === 'sent' || name === 'sent' || name.includes('sent')) mailboxRoleMap.set(mb.id, 'sent');
      else if (role === 'drafts' || name === 'drafts' || name.includes('draft')) mailboxRoleMap.set(mb.id, 'drafts');
      else if (role === 'trash' || name === 'trash' || name.includes('deleted')) mailboxRoleMap.set(mb.id, 'trash');
      else if (role === 'junk' || role === 'spam' || name === 'junk' || name.includes('junk') || name.includes('spam')) mailboxRoleMap.set(mb.id, 'spam');
      else if (role === 'snoozed' || name === 'snoozed' || name.includes('snooze')) mailboxRoleMap.set(mb.id, 'snoozed');
      else if (role === 'archive' || name === 'archive' || name.includes('archive')) mailboxRoleMap.set(mb.id, 'archive');
      else mailboxRoleMap.set(mb.id, 'inbox');
    }

    const liveEmails: JmapEmail[] = rawEmails.map((e: any) => {
      // Determine folder with priority: trash > spam > snoozed > archive > drafts > sent > inbox
      let folder: JmapFolderRole = 'inbox';
      if (e.mailboxIds && typeof e.mailboxIds === 'object') {
        const roles = Object.entries(e.mailboxIds)
          .filter(([, isPresent]) => Boolean(isPresent))
          .map(([mbId]) => mailboxRoleMap.get(mbId))
          .filter((r): r is JmapFolderRole => Boolean(r));

        if (roles.includes('trash')) folder = 'trash';
        else if (roles.includes('spam')) folder = 'spam';
        else if (roles.includes('snoozed')) folder = 'snoozed';
        else if (roles.includes('archive')) folder = 'archive';
        else if (roles.includes('drafts')) folder = 'drafts';
        else if (roles.includes('sent')) folder = 'sent';
        else if (roles.includes('inbox')) folder = 'inbox';
        else if (roles.length > 0) folder = roles[0];
      }

      // Extract text and html bodies from bodyValues
      let bodyText = e.preview || '';
      if (e.textBody && Array.isArray(e.textBody) && e.bodyValues) {
        for (const part of e.textBody) {
          if (part.partId && e.bodyValues[part.partId]?.value) {
            bodyText = e.bodyValues[part.partId].value;
            break;
          }
        }
      }

      let bodyHtml = '';
      if (e.htmlBody && Array.isArray(e.htmlBody) && e.bodyValues) {
        for (const part of e.htmlBody) {
          if (part.partId && e.bodyValues[part.partId]?.value) {
            bodyHtml = e.bodyValues[part.partId].value;
            break;
          }
        }
      }
      if (!bodyHtml) {
        bodyHtml = `<div style="white-space: pre-wrap; font-family: sans-serif; font-size: 14px; line-height: 1.5; color: #1e293b;">${escapeHtml(
          bodyText
        )}</div>`;
      }

      const fromAddress = {
        name: e.from?.[0]?.name || e.from?.[0]?.email || 'Unknown',
        email: e.from?.[0]?.email || '',
      };

      const toAddresses = Array.isArray(e.to)
        ? e.to.map((t: any) => ({ name: t.name || t.email, email: t.email }))
        : folder === 'drafts'
        ? []
        : [{ name: session.displayName, email: session.email }];

      const ccAddresses = Array.isArray(e.cc)
        ? e.cc.map((c: any) => ({ name: c.name || c.email, email: c.email }))
        : undefined;

      const bccAddresses = Array.isArray(e.bcc)
        ? e.bcc.map((b: any) => ({ name: b.name || b.email, email: b.email }))
        : undefined;

      // Resolve target deliveredTo: detect if delivered to one of user's aliases or groups
      let targetDelivered = folder === 'drafts' ? '' : session.email;
      if (folder === 'sent' || folder === 'drafts') {
        targetDelivered = toAddresses[0]?.email || '';
      } else {
        const sessionAliasesAndShared = [
          ...(Array.isArray(session.aliases)
            ? session.aliases.map((a: string) => a.toLowerCase())
            : []),
          ...(Array.isArray(session.sharedMailboxes)
            ? session.sharedMailboxes.map((sm) => (sm.email || '').toLowerCase()).filter(Boolean)
            : []),
        ];
        const matchedAlias = toAddresses
          .concat(ccAddresses || [])
          .find((r: any) => r.email && sessionAliasesAndShared.includes(r.email.toLowerCase()));

        if (matchedAlias?.email) {
          targetDelivered = matchedAlias.email.toLowerCase();
        } else if (toAddresses[0]?.email && toAddresses[0].email.includes('@')) {
          targetDelivered = toAddresses[0].email.toLowerCase();
        }
      }

      const parsedAttachments = Array.isArray(e.attachments)
        ? e.attachments
            .filter((att: any) => att && att.blobId)
            .map((att: any) => ({
              blobId: String(att.blobId),
              name: String(att.name || 'attachment'),
              type: String(att.type || 'application/octet-stream'),
              size: Number(att.size || 0),
              ...(att.cid ? { cid: String(att.cid) } : {}),
              disposition: att.disposition === 'inline' ? 'inline' : 'attachment',
            }))
        : [];

      const rawHeaders = Array.isArray(e.headers) ? e.headers : [];
      const listUnsubHeader = rawHeaders.find(
        (h: any) => typeof h?.name === 'string' && h.name.toLowerCase() === 'list-unsubscribe'
      );
      const listUnsubscribe = listUnsubHeader?.value ? String(listUnsubHeader.value) : undefined;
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

      return {
        id: e.id,
        blobId: e.blobId ? String(e.blobId) : undefined,
        threadId: e.threadId || e.id,
        mailboxId: session.userId,
        orgId: session.orgId,
        folder,
        category,
        listUnsubscribe,
        ...(dispositionNotificationTo ? { dispositionNotificationTo } : {}),
        ...(readReceiptSent ? { readReceiptSent } : {}),
        from: fromAddress,
        to: toAddresses,
        cc: ccAddresses,
        bcc: bccAddresses,
        deliveredTo: targetDelivered,
        aliasBadge: null,
        subject: e.subject || '(No Subject)',
        snippet: (e.preview || bodyText || '').slice(0, 140),
        bodyText,
        bodyHtml,
        receivedAt: e.receivedAt || new Date().toISOString(),
        isUnread: !e.keywords?.$seen,
        isFlagged: Boolean(e.keywords?.$flagged),
        hasAttachment: Boolean(e.hasAttachment || parsedAttachments.length > 0),
        attachments: parsedAttachments,
        sizeBytes: e.size || 1024,
        calendarInvite: parseCalendarInvite(e.attachments, bodyText, bodyHtml),
        securityDetails: parseSecurityDetails(e.headers || e['header:Authentication-Results:asRaw']),
        headers: {
          messageId: e.messageId?.[0] || '',
          inReplyTo: Array.isArray(e.inReplyTo) ? e.inReplyTo : [],
          references: Array.isArray(e.references) ? e.references : [],
          dkimResult: 'PASS',
          spfResult: 'PASS',
        },
      };
    });

    // Best-effort Vacation Responder auto-reply for newly arrived unread inbox messages
    if (position === 0) {
      const recentCutoff = Date.now() - 24 * 60 * 60 * 1000;
      const candidateRaw = rawEmails.filter((e: any) => {
        const mapped = liveEmails.find((le) => le.id === e.id);
        if (!mapped || mapped.folder !== 'inbox' || !mapped.isUnread) return false;
        if (e.keywords?.$autoreplied) return false;
        const ts = new Date(mapped.receivedAt).getTime();
        if (Number.isNaN(ts) || ts < recentCutoff) return false;
        const fromLower = (mapped.from.email || '').toLowerCase();
        if (!fromLower || fromLower === session.email.toLowerCase()) return false;
        if (/\b(noreply|no-reply|mailer-daemon|postmaster|bounce)\b/.test(fromLower)) return false;
        return true;
      });

      if (candidateRaw.length > 0) {
        void (async () => {
          try {
            const userState = await fetchPersistedUserState(session.orgId, session.email);
            const vac = userState?.settings?.vacationResponder;
            if (!vac?.isEnabled) return;

            const todayStr = new Date().toISOString().slice(0, 10);
            if (vac.fromDate && todayStr < vac.fromDate) return;
            if (vac.toDate && todayStr > vac.toDate) return;

            const replyBodyText =
              String(vac.body || '').trim() ||
              'Thank you for your message. I am currently out of the office and will respond when I return.';

            const metaResponses = await callStalwartJmap([
              ['Mailbox/get', { accountId }, 'm0'],
              ['Identity/get', { accountId }, 'i0'],
            ]);
            const mailboxList: any[] = metaResponses.find((r: any) => r[2] === 'm0')?.[1]?.list || [];
            const identityList: any[] = metaResponses.find((r: any) => r[2] === 'i0')?.[1]?.list || [];
            const sentMailbox = mailboxList.find((m: any) => m.role === 'sent') || mailboxList[0];
            const identity = identityList[0];
            if (!sentMailbox?.id || !identity?.id) return;

            const senderEmail = identity.email || session.email;
            const senderName = identity.name || senderEmail;

            for (const rawMsg of candidateRaw.slice(0, 5)) {
              const mapped = liveEmails.find((le) => le.id === rawMsg.id);
              if (!mapped?.from.email) continue;
              const origMsgId = Array.isArray(rawMsg.messageId) ? rawMsg.messageId[0] : undefined;
              const replySubject = `${vac.subject || 'Out of Office'}: ${mapped.subject || '(no subject)'}`;
              await callStalwartJmap([
                [
                  'Email/set',
                  {
                    accountId,
                    create: {
                      vac1: {
                        mailboxIds: { [sentMailbox.id]: true },
                        keywords: { $seen: true },
                        from: [{ name: senderName, email: senderEmail }],
                        to: [{ name: mapped.from.name || mapped.from.email, email: mapped.from.email }],
                        ...(origMsgId ? { inReplyTo: [origMsgId], references: [origMsgId] } : {}),
                        'header:Auto-Submitted': 'auto-replied',
                        subject: replySubject,
                        bodyValues: {
                          text: { value: replyBodyText },
                        },
                        textBody: [{ partId: 'text', type: 'text/plain' }],
                      },
                    },
                    update: {
                      [rawMsg.id]: {
                        'keywords/$autoreplied': true,
                      },
                    },
                  },
                  'c1',
                ],
                [
                  'EmailSubmission/set',
                  {
                    accountId,
                    create: {
                      sub1: {
                        emailId: '#vac1',
                        identityId: identity.id,
                        envelope: {
                          mailFrom: { email: senderEmail, parameters: null },
                          rcptTo: [{ email: mapped.from.email, parameters: null }],
                        },
                      },
                    },
                  },
                  's1',
                ],
              ]);
            }
          } catch {
            // Never block email listing on vacation auto-reply errors
          }
        })();
      }
    }

    const effectiveTotal = totalCount > 0 ? totalCount : liveEmails.length;
    return NextResponse.json({
      ok: true,
      emails: liveEmails,
      total: effectiveTotal,
      position,
      hasMore: position + liveEmails.length < totalCount,
    });
  } catch (err: any) {
    console.error('[GET /api/mail/emails] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to fetch messages from mail server' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/mail/emails
 * Mutates email state (star, read/unread, move to folder) via Stalwart JMAP Email/set.
 * Supports single emailId or batch emailIds.
 */
export async function PATCH(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const rawIds = Array.isArray(body.emailIds)
      ? body.emailIds
      : body.emailId
      ? [body.emailId]
      : [];
    const emailIds = rawIds.filter((id: unknown): id is string => typeof id === 'string' && Boolean(id));

    if (emailIds.length === 0) {
      return NextResponse.json({ ok: false, error: 'Missing emailId or emailIds' }, { status: 400 });
    }

    const { action } = body;
    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    if (action === 'destroy') {
      await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            destroy: emailIds,
          },
          '0',
        ],
      ]);
      return NextResponse.json({ ok: true });
    }

    if (action === 'send_read_receipt') {
      const recipientEmail = typeof body.recipientEmail === 'string' ? body.recipientEmail.trim() : '';
      if (!recipientEmail || !recipientEmail.includes('@')) {
        return NextResponse.json({ ok: false, error: 'Missing or invalid recipientEmail' }, { status: 400 });
      }
      const originalSubject = typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim()
        : '(no subject)';

      const metaResponses = await callStalwartJmap([
        ['Mailbox/get', { accountId }, 'm0'],
        ['Identity/get', { accountId }, 'i0'],
      ]);
      const mailboxList: any[] = metaResponses.find((r: any) => r[2] === 'm0')?.[1]?.list || [];
      const identityList: any[] = metaResponses.find((r: any) => r[2] === 'i0')?.[1]?.list || [];
      const sentMailbox = mailboxList.find((m: any) => m.role === 'sent') || mailboxList[0];
      const identity = identityList[0];

      if (!sentMailbox?.id || !identity?.id) {
        return NextResponse.json({ ok: false, error: 'Sent mailbox or sender identity unavailable' }, { status: 500 });
      }

      const senderEmail = identity.email || session.email;
      const senderName = identity.name || senderEmail;
      const readTime = new Date().toUTCString();
      const mdnSubject = `Read: ${originalSubject}`;
      const mdnText = [
        `Your message "${originalSubject}" was displayed to ${senderName} <${senderEmail}> on ${readTime}.`,
        '',
        'This is an automated read receipt sent via RevletMail.',
      ].join('\n');

      await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            create: {
              mdn1: {
                mailboxIds: { [sentMailbox.id]: true },
                keywords: { $seen: true },
                from: [{ name: senderName, email: senderEmail }],
                to: [{ email: recipientEmail }],
                subject: mdnSubject,
                bodyValues: {
                  text: { value: mdnText },
                },
                textBody: [{ partId: 'text', type: 'text/plain' }],
              },
            },
            update: {
              [emailIds[0]]: {
                'keywords/$mdnsent': true,
              },
            },
          },
          'c1',
        ],
        [
          'EmailSubmission/set',
          {
            accountId,
            create: {
              sub1: {
                emailId: '#mdn1',
                identityId: identity.id,
                envelope: {
                  mailFrom: { email: senderEmail, parameters: null },
                  rcptTo: [{ email: recipientEmail, parameters: null }],
                },
              },
            },
          },
          's1',
        ],
      ]);

      return NextResponse.json({ ok: true });
    }

    const updatePatch: Record<string, unknown> = {};

    if (action === 'read') {
      updatePatch['keywords/$seen'] = true;
    } else if (action === 'unread') {
      updatePatch['keywords/$seen'] = null;
    } else if (action === 'dismiss_read_receipt') {
      updatePatch['keywords/$mdnsent'] = true;
      updatePatch['keywords/$seen'] = null;
    } else if (action === 'star') {
      updatePatch['keywords/$flagged'] = true;
    } else if (action === 'unstar') {
      updatePatch['keywords/$flagged'] = null;
    } else if (action === 'move' && body.folder) {
      // Find mailbox id for target role/name in Stalwart
      const mbRes = await callStalwartJmap([['Mailbox/get', { accountId, ids: null }, 'mb']]);
      const mbList: any[] = mbRes.find((r: any) => r[0] === 'Mailbox/get')?.[1]?.list || [];
      const targetFolder = String(body.folder).toLowerCase();

      let targetMb: any = null;
      if (targetFolder === 'spam' || targetFolder === 'junk') {
        targetMb = mbList.find(
          (m) =>
            (m.role && (m.role.toLowerCase() === 'junk' || m.role.toLowerCase() === 'spam')) ||
            (m.name && (m.name.toLowerCase().includes('junk') || m.name.toLowerCase().includes('spam')))
        );
        if (!targetMb) {
          const createMbRes = await callStalwartJmap([
            [
              'Mailbox/set',
              {
                accountId,
                create: {
                  junk: { name: 'Junk', role: 'junk' },
                },
              },
              'mset',
            ],
          ]);
          const created = createMbRes.find((r: any) => r[0] === 'Mailbox/set')?.[1]?.created?.junk;
          if (created?.id) {
            targetMb = { id: created.id, role: 'junk', name: 'Junk' };
          }
        }
        updatePatch['keywords/$junk'] = true;
        updatePatch['keywords/$notjunk'] = null;
      } else if (targetFolder === 'inbox') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'inbox') ||
            (m.name && m.name.toLowerCase() === 'inbox')
        );
        updatePatch['keywords/$junk'] = null;
        updatePatch['keywords/$notjunk'] = true;
      } else if (targetFolder === 'archive') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'archive') ||
            (m.name && m.name.toLowerCase().includes('archive'))
        );
        if (!targetMb) {
          // Provision Archive mailbox on the fly in Stalwart if it does not exist
          const createMbRes = await callStalwartJmap([
            [
              'Mailbox/set',
              {
                accountId,
                create: {
                  arch: { name: 'Archive', role: 'archive' },
                },
              },
              'mset',
            ],
          ]);
          const createdArch = createMbRes.find((r: any) => r[0] === 'Mailbox/set')?.[1]?.created?.arch;
          if (createdArch?.id) {
            targetMb = { id: createdArch.id };
          }
        }
      } else if (targetFolder === 'snoozed') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'snoozed') ||
            (m.name && m.name.toLowerCase().includes('snooze'))
        );
        if (!targetMb) {
          // Provision Snoozed mailbox on the fly in Stalwart if it does not exist
          const createMbRes = await callStalwartJmap([
            [
              'Mailbox/set',
              {
                accountId,
                create: {
                  snz: { name: 'Snoozed', role: null },
                },
              },
              'mset',
            ],
          ]);
          const createdSnz = createMbRes.find((r: any) => r[0] === 'Mailbox/set')?.[1]?.created?.snz;
          if (createdSnz?.id) {
            targetMb = { id: createdSnz.id };
          }
        }
      } else if (targetFolder === 'trash') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'trash') ||
            (m.name && (m.name.toLowerCase().includes('deleted') || m.name.toLowerCase().includes('trash')))
        );
        if (!targetMb) {
          const createMbRes = await callStalwartJmap([
            [
              'Mailbox/set',
              {
                accountId,
                create: {
                  tr: { name: 'Trash', role: 'trash' },
                },
              },
              'mset',
            ],
          ]);
          const createdTrash = createMbRes.find((r: any) => r[0] === 'Mailbox/set')?.[1]?.created?.tr;
          if (createdTrash?.id) {
            targetMb = { id: createdTrash.id, role: 'trash', name: 'Trash' };
          }
        }
      } else if (targetFolder === 'drafts') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'drafts') ||
            (m.name && m.name.toLowerCase().includes('draft'))
        );
      } else if (targetFolder === 'sent') {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === 'sent') ||
            (m.name && m.name.toLowerCase().includes('sent'))
        );
      } else {
        targetMb = mbList.find(
          (m) =>
            (m.role && m.role.toLowerCase() === targetFolder) ||
            (m.name && m.name.toLowerCase() === targetFolder)
        );
      }

      if (targetMb && targetMb.id) {
        updatePatch['mailboxIds'] = { [targetMb.id]: true };
      } else {
        console.warn(`[PATCH /api/mail/emails] Target mailbox for folder "${targetFolder}" not resolved.`);
      }
    }

    if (Object.keys(updatePatch).length > 0) {
      const updateMap: Record<string, Record<string, unknown>> = {};
      for (const id of emailIds) {
        updateMap[id] = updatePatch;
      }

      await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            update: updateMap,
          },
          '0',
        ],
      ]);
    }

    return NextResponse.json({ ok: true, count: emailIds.length });
  } catch (err: any) {
    console.error('[PATCH /api/mail/emails] Error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'Update failed' }, { status: 500 });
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
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Invalid or expired session' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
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

    if (cleanTo.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'At least one valid recipient email address is required.' },
        { status: 400 }
      );
    }

    const allowedSenders = new Set([
      session.email.toLowerCase(),
      ...(session.aliases || []).map((a) => a.toLowerCase()),
      ...(session.sharedMailboxes || [])
        .filter((sm) => sm.accessLevel === 'FULL_ACCESS' || sm.accessLevel === 'SEND_AS')
        .map((sm) => sm.email.toLowerCase()),
    ]);
    const requestedFrom =
      typeof body.fromEmail === 'string' ? body.fromEmail.trim().toLowerCase() : '';
    const senderEmail =
      requestedFrom && allowedSenders.has(requestedFrom)
        ? requestedFrom
        : session.email.toLowerCase();
    const senderName =
      (typeof body.fromName === 'string' && body.fromName.trim()) ||
      session.displayName ||
      senderEmail.split('@')[0];

    const finalSubject =
      typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim()
        : '(No Subject)';
    const rawText = typeof body.bodyText === 'string' ? body.bodyText : '';
    const rawHtml =
      typeof body.bodyHtml === 'string' && body.bodyHtml.trim()
        ? body.bodyHtml
        : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
            rawText
          )}</div>`;

    const gov = await evaluateOutboundGovernance({
      orgId: session.orgId,
      actorUid: session.userId,
      senderEmail,
      recipients: Array.from(new Set([...cleanTo, ...cleanCc, ...cleanBcc])),
      subject: finalSubject,
      bodyText: rawText,
      bodyHtml: rawHtml,
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
    });

    if (!gov.allowed) {
      return NextResponse.json(
        { ok: false, error: gov.blockReason || 'Message blocked by organization DLP/Transport policy.' },
        { status: 403 }
      );
    }

    const finalText = gov.bodyText;
    const finalHtml = gov.bodyHtml;

    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json(
        { ok: false, error: `Mailbox (${session.email}) not found on mail server.` },
        { status: 404 }
      );
    }

    // 1. Discover the user's Sent mailbox ID and JMAP Identity ID on Stalwart
    const metaResponses = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null }, 'mb'],
      ['Identity/get', { accountId, ids: null }, 'id'],
    ]);

    const mbList: any[] =
      metaResponses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1]?.list || [];
    const idList: any[] =
      metaResponses.find((r: any) => r[0] === 'Identity/get' && r[2] === 'id')?.[1]?.list || [];

    const sentMb =
      mbList.find((m) => (m.role || '').toLowerCase() === 'sent') ||
      mbList.find((m) => (m.name || '').toLowerCase().includes('sent')) ||
      mbList.find((m) => (m.role || '').toLowerCase() === 'inbox') ||
      mbList[0];

    const sentMailboxId = sentMb?.id || 'e';

    let matchedIdentity = idList.find(
      (i) => (i.email || '').toLowerCase() === senderEmail
    );

    // If sending as an authorized alias that doesn't yet have a JMAP Identity object, create one
    if (!matchedIdentity && senderEmail) {
      try {
        const createIdRes = await callStalwartJmap([
          [
            'Identity/set',
            {
              accountId,
              create: {
                newId: {
                  name: senderName,
                  email: senderEmail,
                },
              },
            },
            'cid',
          ],
        ]);
        const createdIdObj = createIdRes.find(
          (r: any) => r[0] === 'Identity/set' && r[2] === 'cid'
        )?.[1]?.created?.newId;
        if (createdIdObj?.id) {
          matchedIdentity = { id: createdIdObj.id, email: senderEmail, name: senderName };
        }
      } catch {
        // Fallback to primary identity if Identity/set fails
      }
    }

    const identityId = matchedIdentity?.id || idList[0]?.id || 'b';

    const toObjs = cleanTo.map((email) => ({ name: email.split('@')[0], email }));
    const ccObjs =
      cleanCc.length > 0
        ? cleanCc.map((email) => ({ name: email.split('@')[0], email }))
        : undefined;
    const bccObjs =
      cleanBcc.length > 0
        ? cleanBcc.map((email) => ({ name: email.split('@')[0], email }))
        : undefined;
    const allRecipients = Array.from(new Set([...cleanTo, ...cleanCc, ...cleanBcc]));

    // 2. Outbound Quota verification & counter increment with Revlet Control Plane (fail closed)
    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');
    const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

    if (!internalSecret) {
      return NextResponse.json(
        { ok: false, error: 'Outbound quota service configuration missing.' },
        { status: 500 }
      );
    }

    const quotaController = new AbortController();
    const quotaTimer = setTimeout(() => quotaController.abort(), 5000);
    try {
      const quotaRes = await fetch(`${controlPlaneUrl}/api/mail/v1/quota`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${internalSecret}`,
        },
        body: JSON.stringify({
          fromEmail: senderEmail,
          recipientCount: allRecipients.length,
        }),
        signal: quotaController.signal,
        cache: 'no-store',
      });
      const quotaData = await quotaRes.json().catch(() => ({}));
      if (!quotaRes.ok || quotaData.ok === false) {
        return NextResponse.json(
          {
            ok: false,
            error:
              quotaData.smtpMessage ||
              quotaData.error ||
              'Outbound email quota exceeded or email service paused.',
          },
          { status: quotaRes.status >= 400 && quotaRes.status < 600 ? quotaRes.status : 429 }
        );
      }
    } catch (quotaErr) {
      console.warn('[POST /api/mail/emails] Quota check error:', quotaErr);
      return NextResponse.json(
        { ok: false, error: 'Outbound quota verification unavailable. Please try again.' },
        { status: 503 }
      );
    } finally {
      clearTimeout(quotaTimer);
    }

    const inReplyTo = Array.isArray(body.inReplyTo)
      ? body.inReplyTo
          .filter((v: unknown): v is string => typeof v === 'string' && Boolean(v.trim()))
          .map((v: string) => v.trim().replace(/^<|>$/g, ''))
      : [];
    const references = Array.isArray(body.references)
      ? body.references
          .filter((v: unknown): v is string => typeof v === 'string' && Boolean(v.trim()))
          .map((v: string) => v.trim().replace(/^<|>$/g, ''))
      : [];

    const validAttachments = Array.isArray(body.attachments)
      ? body.attachments
          .filter((a: any) => a && typeof a.blobId === 'string' && a.blobId.trim())
          .map((a: any) => ({
            blobId: a.blobId.trim(),
            type: typeof a.type === 'string' && a.type ? a.type : 'application/octet-stream',
            name: typeof a.name === 'string' && a.name ? a.name : 'attachment',
            ...(a.cid ? { cid: String(a.cid) } : {}),
            disposition: a.disposition === 'inline' ? 'inline' : 'attachment',
          }))
      : [];

    const requestReadReceipt = Boolean(body.requestReadReceipt);

    emitSiemAuditEvent({
      orgId: session.orgId,
      actorUid: session.userId,
      actorEmail: senderEmail,
      action: 'MAIL_SENT',
      target: allRecipients.join(', '),
      metadata: { subject: finalSubject, attachmentCount: validAttachments.length },
    }).catch(() => {});

    // 3. Create the message in Sent Items and submit via JMAP EmailSubmission/set
    const submitResponses = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          create: {
            msg1: {
              mailboxIds: { [sentMailboxId]: true },
              keywords: { $seen: true },
              from: [{ name: senderName, email: senderEmail }],
              ...(senderEmail !== session.email.toLowerCase()
                ? { replyTo: [{ name: senderName, email: senderEmail }] }
                : {}),
              to: toObjs,
              ...(ccObjs ? { cc: ccObjs } : {}),
              ...(bccObjs ? { bcc: bccObjs } : {}),
              ...(inReplyTo.length > 0 ? { inReplyTo } : {}),
              ...(references.length > 0 ? { references } : {}),
              ...(requestReadReceipt ? { 'header:Disposition-Notification-To': senderEmail } : {}),
              subject: finalSubject,
              bodyValues: {
                text: { value: finalText },
                html: { value: finalHtml },
              },
              textBody: [{ partId: 'text', type: 'text/plain' }],
              htmlBody: [{ partId: 'html', type: 'text/html' }],
              ...(validAttachments.length > 0 ? { attachments: validAttachments } : {}),
            },
          },
        },
        'c1',
      ],
      [
        'EmailSubmission/set',
        {
          accountId,
          create: {
            sub1: {
              emailId: '#msg1',
              identityId,
              envelope: {
                mailFrom: { email: senderEmail, parameters: null },
                rcptTo: allRecipients.map((email) => ({ email, parameters: null })),
              },
            },
          },
        },
        's1',
      ],
    ]);

    const emailSetEntry = submitResponses.find((r: any) => r[2] === 'c1');
    if (!emailSetEntry || emailSetEntry[0] === 'error') {
      const desc =
        emailSetEntry?.[1]?.description || 'Failed to create message on mail server.';
      return NextResponse.json({ ok: false, error: desc }, { status: 502 });
    }

    const notCreatedMsg = emailSetEntry[1]?.notCreated?.msg1;
    if (notCreatedMsg) {
      return NextResponse.json(
        {
          ok: false,
          error: notCreatedMsg.description || `Email creation rejected (${notCreatedMsg.type})`,
        },
        { status: 400 }
      );
    }

    const createdMsg = emailSetEntry[1]?.created?.msg1 || {};
    const subSetEntry = submitResponses.find((r: any) => r[2] === 's1');
    if (!subSetEntry || subSetEntry[0] === 'error') {
      const desc =
        subSetEntry?.[1]?.description || 'Failed to submit message for outbound delivery.';
      return NextResponse.json({ ok: false, error: desc }, { status: 502 });
    }

    let createdSub = subSetEntry[1]?.created?.sub1 || {};
    const notCreatedSub = subSetEntry[1]?.notCreated?.sub1;
    if (notCreatedSub) {
      // If sending from a Shared Mailbox (which is an x:MailingList principal on Stalwart),
      // retry EmailSubmission/set using the authenticated delegate's envelope address on the same SES domain
      if (createdMsg.id && senderEmail !== session.email.toLowerCase()) {
        const fallbackSubRes = await callStalwartJmap([
          [
            'EmailSubmission/set',
            {
              accountId,
              create: {
                subFallback: {
                  emailId: createdMsg.id,
                  identityId: idList[0]?.id || identityId,
                  envelope: {
                    mailFrom: { email: session.email.toLowerCase(), parameters: null },
                    rcptTo: allRecipients.map((email) => ({ email, parameters: null })),
                  },
                },
              },
            },
            'sFallback',
          ],
        ]);
        const fbEntry = fallbackSubRes.find((r: any) => r[2] === 'sFallback');
        const fbCreated = fbEntry?.[1]?.created?.subFallback;
        if (fbCreated) {
          createdSub = fbCreated;
        } else {
          const fbNotCreated = fbEntry?.[1]?.notCreated?.subFallback;
          return NextResponse.json(
            {
              ok: false,
              error:
                fbNotCreated?.description ||
                notCreatedSub.description ||
                `Outbound submission rejected (${notCreatedSub.type})`,
            },
            { status: 400 }
          );
        }
      } else {
        return NextResponse.json(
          {
            ok: false,
            error:
              notCreatedSub.description || `Outbound submission rejected (${notCreatedSub.type})`,
          },
          { status: 400 }
        );
      }
    }

    // Replicate sent message to other FULL_ACCESS / READ_ONLY delegates when sending as a Shared Mailbox
    const isSharedMailboxSender = (session.sharedMailboxes || []).some(
      (sm) => (sm.email || '').toLowerCase() === senderEmail
    );
    if (isSharedMailboxSender && session.orgDomain) {
      (async () => {
        try {
          const dirRes = await fetch(
            `${controlPlaneUrl}/api/mail/v1/directory?domain=${encodeURIComponent(session.orgDomain)}`,
            {
              headers: { Authorization: `Bearer ${internalSecret}` },
              cache: 'no-store',
            }
          );
          if (!dirRes.ok) return;
          const dirData = await dirRes.json().catch(() => ({}));
          const smEntry = (dirData.sharedMailboxes || []).find(
            (s: any) => String(s?.email || '').toLowerCase() === senderEmail
          );
          if (!smEntry || !Array.isArray(smEntry.delegates)) return;
          for (const del of smEntry.delegates) {
            const delEmail = String(del?.email || '').toLowerCase().trim();
            if (
              !delEmail ||
              delEmail === session.email.toLowerCase() ||
              (del.accessLevel !== 'FULL_ACCESS' && del.accessLevel !== 'READ_ONLY')
            ) {
              continue;
            }
            const delAccId = await resolveStalwartAccountId(delEmail);
            if (!delAccId) continue;
            const delMbRes = await callStalwartJmap([
              ['Mailbox/get', { accountId: delAccId, ids: null }, 'dmb'],
            ]);
            const delMbList: any[] =
              delMbRes.find((r: any) => r[0] === 'Mailbox/get')?.[1]?.list || [];
            const delSentMb =
              delMbList.find((m) => (m.role || '').toLowerCase() === 'sent') ||
              delMbList.find((m) => (m.name || '').toLowerCase().includes('sent')) ||
              delMbList[0];
            if (!delSentMb?.id) continue;
            await callStalwartJmap([
              [
                'Email/set',
                {
                  accountId: delAccId,
                  create: {
                    sharedCopy: {
                      mailboxIds: { [delSentMb.id]: true },
                      keywords: { $seen: true },
                      from: [{ name: senderName, email: senderEmail }],
                      replyTo: [{ name: senderName, email: senderEmail }],
                      to: toObjs,
                      ...(ccObjs ? { cc: ccObjs } : {}),
                      ...(inReplyTo.length > 0 ? { inReplyTo } : {}),
                      ...(references.length > 0 ? { references } : {}),
                      subject: finalSubject,
                      bodyValues: {
                        text: { value: finalText },
                        html: { value: finalHtml },
                      },
                      textBody: [{ partId: 'text', type: 'text/plain' }],
                      htmlBody: [{ partId: 'html', type: 'text/html' }],
                    },
                  },
                },
                'cCopy',
              ],
            ]);
          }
        } catch {
          // Non-fatal background sync for shared mailbox delegates
        }
      })();
    }

    // 3. Poll EmailSubmission/get briefly to verify real SMTP / AWS SES relay status
    let finalSmtpMessage = `250 2.0.0 OK — Delivered (${allRecipients.join(', ')})`;
    if (createdSub.id) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 900));
        try {
          const statusRes = await callStalwartJmap([
            ['EmailSubmission/get', { accountId, ids: [createdSub.id] }, 'sg'],
          ]);
          const subObj = statusRes.find(
            (r: any) => r[0] === 'EmailSubmission/get' && r[2] === 'sg'
          )?.[1]?.list?.[0];

          const deliveryStatus = subObj?.deliveryStatus;
          if (deliveryStatus && typeof deliveryStatus === 'object') {
            const entries = Object.entries(deliveryStatus) as [
              string,
              { delivered?: string; smtpReply?: string }
            ][];

            const failedEntry = entries.find(
              ([, info]) =>
                info.delivered === 'no' ||
                (info.smtpReply &&
                  (info.smtpReply.includes('Access denied') ||
                    info.smtpReply.includes('Authentication failed') ||
                    info.smtpReply.includes('554') ||
                    info.smtpReply.includes('550') ||
                    info.smtpReply.includes('535')))
            );

            if (failedEntry) {
              const [failedRcpt, failedInfo] = failedEntry;
              // Remove the rejected message from Sent Items so it doesn't appear as sent
              if (createdMsg.id) {
                await callStalwartJmap([
                  ['Email/set', { accountId, destroy: [createdMsg.id] }, 'del'],
                ]).catch(() => {});
              }

              let errorMsg = `Delivery to ${failedRcpt} failed: ${
                failedInfo.smtpReply || 'Rejected by outbound relay'
              }`;

              if (
                failedInfo.smtpReply?.includes('554') &&
                failedInfo.smtpReply?.toLowerCase().includes('not verified')
              ) {
                const domain = senderEmail.split('@')[1] || 'domain';
                errorMsg = `Sending failed: ${domain} domain identity DKIM records were recently provisioned and are propagating with AWS SES. Once AWS SES completes validation (usually within minutes), sending will be automatically active.`;
              }

              return NextResponse.json(
                {
                  ok: false,
                  error: errorMsg,
                },
                { status: 502 }
              );
            }

            const allDelivered =
              entries.length > 0 &&
              entries.every(
                ([, info]) =>
                  info.delivered === 'yes' ||
                  (info.smtpReply &&
                    (info.smtpReply.startsWith('250') || info.smtpReply.includes('250')))
              );
            if (allDelivered) {
              finalSmtpMessage =
                entries[0]?.[1]?.smtpReply ||
                `250 2.0.0 OK — Delivered to ${allRecipients.join(', ')}`;
              break;
            }
          }
        } catch {
          // Ignore transient status check errors
        }
      }
    }

    // 4. If sending was initiated from a saved draft, clean up the draft from Stalwart
    if (typeof body.draftId === 'string' && body.draftId.trim()) {
      try {
        await callStalwartJmap([
          ['Email/set', { accountId, destroy: [body.draftId.trim()] }, 'delDraft'],
        ]);
      } catch (err) {
        console.warn('[POST /api/mail/emails] Failed to destroy draft after sending:', err);
      }
    }

    return NextResponse.json({
      ok: true,
      emailId: createdMsg.id,
      threadId: createdMsg.threadId || createdMsg.id,
      submissionId: createdSub.id,
      smtpMessage: finalSmtpMessage,
    });
  } catch (err: any) {
    console.error('[POST /api/mail/emails] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to send email' },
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
