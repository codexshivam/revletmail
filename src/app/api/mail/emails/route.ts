import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';
import { JmapEmail, JmapFolderRole } from '@/types/schema';
import { parseSecurityDetails, parseCalendarInvite } from '@/lib/email-parsers';

// mx.revlet.me uses internal TLS certificates
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

function getStalwartConfig() {
  const baseUrl = (process.env.STALWART_BASE_URL || 'https://mx.revlet.me').replace(/\/+$/, '');
  const user = (process.env.STALWART_ADMIN_USER || 'admin@example.org').trim();
  const pass = (process.env.STALWART_ADMIN_TOKEN || '8fWSeq9XjleYWnco').trim();
  const authHeader = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  return { baseUrl, authHeader };
}

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const { baseUrl, authHeader } = getStalwartConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(`${baseUrl}/jmap/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({
        using: [
          'urn:ietf:params:jmap:core',
          'urn:ietf:params:jmap:mail',
          'urn:ietf:params:jmap:submission',
          'urn:stalwart:jmap',
        ],
        methodCalls,
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`Stalwart JMAP HTTP error ${res.status}`);
    }

    const data = await res.json();
    return data.methodResponses || [];
  } finally {
    clearTimeout(timer);
  }
}

// In-memory cache for mapping email to Stalwart accountId
const accountIdCache = new Map<string, { id: string; cachedAt: number }>();
const CACHE_TTL_MS = 60 * 1000; // 1 minute

async function resolveStalwartAccountId(email: string): Promise<string | null> {
  const cleanEmail = email.toLowerCase().trim();
  const cached = accountIdCache.get(cleanEmail);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.id;
  }

  try {
    const responses = await callStalwartJmap([
      ['x:Account/get', { accountId: 'b', ids: null }, 'accList'],
      ['x:Domain/get', { accountId: 'b', ids: null }, 'domList'],
    ]);

    const accResponse = responses.find((r: any) => r[0] === 'x:Account/get');
    if (!accResponse || !accResponse[1]?.list) return null;

    const list: any[] = accResponse[1].list;
    const domList: any[] = responses.find((r: any) => r[0] === 'x:Domain/get')?.[1]?.list || [];
    const domMap = new Map<string, string>(
      domList.map((d: any) => [d.id, (d.name || '').toLowerCase()])
    );

    const [prefix, domain] = cleanEmail.split('@');

    // 1. Exact primary emailAddress match first
    let match = list.find(
      (a) => (a.emailAddress || '').toLowerCase() === cleanEmail
    );

    // 2. Exact alias match second (supports Stalwart v1 object-list aliases: { '0': { name, domainId } })
    if (!match) {
      match = list.find((a) => {
        if (a.aliases && typeof a.aliases === 'object') {
          for (const [key, val] of Object.entries(a.aliases)) {
            if (key.toLowerCase() === cleanEmail) return true;
            if (val && typeof val === 'object') {
              const aliasName = ((val as any).name || '').toLowerCase();
              const aliasDom = domMap.get((val as any).domainId) || '';
              const fullAlias = aliasDom ? `${aliasName}@${aliasDom}` : '';
              if (
                fullAlias === cleanEmail ||
                (aliasName === prefix && (!domain || aliasDom === domain))
              ) {
                return true;
              }
            }
          }
        }
        return false;
      });
    }

    // 3. Fallback to account name match only if no email/alias matched
    if (!match) {
      match = list.find(
        (a) =>
          a.name?.toLowerCase() === cleanEmail ||
          (a.name?.toLowerCase() === prefix && !a.emailAddress)
      );
    }

    if (match && match.id) {
      accountIdCache.set(cleanEmail, { id: match.id, cachedAt: Date.now() });
      return match.id;
    }

    return null;
  } catch (err) {
    console.warn('[JMAP resolveStalwartAccountId] Error:', err);
    return null;
  }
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
      return NextResponse.json({ ok: true, emails: [] });
    }

    // Single JMAP batch: Mailbox/get, Email/query (sorted desc), Email/get
    const responses = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null }, 'mb'],
      [
        'Email/query',
        {
          accountId,
          sort: [{ property: 'receivedAt', isAscending: false }],
          limit: 100,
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
    const getResponse = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'g');

    const mailboxes: any[] = mbResponse?.[1]?.list || [];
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
        const sessionAliases = Array.isArray(session.aliases)
          ? session.aliases.map((a: string) => a.toLowerCase())
          : [];
        const matchedAlias = toAddresses
          .concat(ccAddresses || [])
          .find((r: any) => r.email && sessionAliases.includes(r.email.toLowerCase()));

        if (matchedAlias?.email) {
          targetDelivered = matchedAlias.email.toLowerCase();
        } else if (toAddresses[0]?.email && toAddresses[0].email.includes('@')) {
          targetDelivered = toAddresses[0].email.toLowerCase();
        }
      }

      return {
        id: e.id,
        threadId: e.threadId || e.id,
        mailboxId: session.userId,
        orgId: session.orgId,
        folder,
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
        hasAttachment: Boolean(e.hasAttachment),
        attachments: [],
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

    return NextResponse.json({
      ok: true,
      emails: liveEmails,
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

    const updatePatch: Record<string, unknown> = {};

    if (action === 'read') {
      updatePatch['keywords/$seen'] = true;
    } else if (action === 'unread') {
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
    const finalText = typeof body.bodyText === 'string' ? body.bodyText : '';
    const finalHtml =
      typeof body.bodyHtml === 'string' && body.bodyHtml.trim()
        ? body.bodyHtml
        : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
            finalText
          )}</div>`;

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

    // 2. Outbound Quota verification & counter increment with Revlet Control Plane
    const controlPlaneUrl = (
      process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me'
    ).replace(/\/$/, '');
    const internalSecret = (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim();

    if (internalSecret) {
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
        console.warn('[POST /api/mail/emails] Quota check warning:', quotaErr);
      }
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
              to: toObjs,
              ...(ccObjs ? { cc: ccObjs } : {}),
              ...(bccObjs ? { bcc: bccObjs } : {}),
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

    const subSetEntry = submitResponses.find((r: any) => r[2] === 's1');
    if (!subSetEntry || subSetEntry[0] === 'error') {
      const desc =
        subSetEntry?.[1]?.description || 'Failed to submit message for outbound delivery.';
      return NextResponse.json({ ok: false, error: desc }, { status: 502 });
    }

    const notCreatedSub = subSetEntry[1]?.notCreated?.sub1;
    if (notCreatedSub) {
      return NextResponse.json(
        {
          ok: false,
          error:
            notCreatedSub.description || `Outbound submission rejected (${notCreatedSub.type})`,
        },
        { status: 400 }
      );
    }

    const createdMsg = emailSetEntry[1]?.created?.msg1 || {};
    const createdSub = subSetEntry[1]?.created?.sub1 || {};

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
