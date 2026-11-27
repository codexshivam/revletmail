import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, SESSION_COOKIE_NAME } from '@/lib/session';
import {
  callStalwartJmap as callStalwartJmapRaw,
  resolveStalwartAccountId,
} from '@/lib/mail-server-client';

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const data = await callStalwartJmapRaw(methodCalls);
  return data.methodResponses || [];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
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
 * POST /api/mail/drafts
 * Saves or updates a draft email in Stalwart Drafts mailbox.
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
    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Find Drafts mailbox ID
    const mbRes = await callStalwartJmap([['Mailbox/get', { accountId, ids: null }, 'mb']]);
    const mbList: any[] = mbRes.find((r: any) => r[0] === 'Mailbox/get')?.[1]?.list || [];
    const draftsMb =
      mbList.find((m) => (m.role || '').toLowerCase() === 'drafts') ||
      mbList.find((m) => (m.name || '').toLowerCase().includes('draft')) ||
      mbList[0];

    const draftsMailboxId = draftsMb?.id || 'd';

    const rawTo: string[] = Array.isArray(body.to) ? body.to : [];
    const rawCc: string[] = Array.isArray(body.cc) ? body.cc : [];
    const rawBcc: string[] = Array.isArray(body.bcc) ? body.bcc : [];

    const toObjs = rawTo
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));
    const ccObjs = rawCc
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));
    const bccObjs = rawBcc
      .map(extractEmail)
      .filter((e) => e.includes('@'))
      .map((e) => ({ name: e.split('@')[0], email: e }));

    const allowedSenders = new Set([
      session.email.toLowerCase(),
      ...(Array.isArray(session.aliases) ? session.aliases.map((a) => a.toLowerCase()) : []),
      ...(Array.isArray(session.sharedMailboxes)
        ? session.sharedMailboxes
            .filter((sm) => sm.accessLevel === 'FULL_ACCESS' || sm.accessLevel === 'SEND_AS')
            .map((sm) => sm.email.toLowerCase())
        : []),
    ]);
    const requestedFrom =
      typeof body.fromEmail === 'string' && body.fromEmail.trim()
        ? body.fromEmail.trim().toLowerCase()
        : session.email.toLowerCase();
    if (!allowedSenders.has(requestedFrom)) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Sender address is not authorized for this account.' },
        { status: 403 }
      );
    }
    const senderEmail = requestedFrom;
    const senderName = (typeof body.fromName === 'string' && body.fromName.trim()) || session.displayName || senderEmail.split('@')[0];
    const subject = typeof body.subject === 'string' ? body.subject : '';
    const bodyText = typeof body.bodyText === 'string' ? body.bodyText : '';
    const bodyHtml =
      typeof body.bodyHtml === 'string' && body.bodyHtml.trim()
        ? body.bodyHtml
        : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
            bodyText
          )}</div>`;

    const draftAttachments = Array.isArray(body.attachments)
      ? body.attachments
          .filter((a: any) => a && typeof a.blobId === 'string' && a.blobId.trim())
          .map((a: any) => ({
            blobId: a.blobId.trim(),
            type: typeof a.type === 'string' && a.type ? a.type : 'application/octet-stream',
            name: typeof a.name === 'string' && a.name ? a.name : 'attachment',
            disposition: a.disposition === 'inline' ? 'inline' : 'attachment',
          }))
      : [];

    const draftData = {
      mailboxIds: { [draftsMailboxId]: true },
      keywords: { $seen: true, $draft: true },
      from: [{ name: senderName, email: senderEmail }],
      to: toObjs,
      ...(ccObjs.length > 0 ? { cc: ccObjs } : {}),
      ...(bccObjs.length > 0 ? { bcc: bccObjs } : {}),
      subject: subject || '(No Subject)',
      bodyValues: {
        text: { value: bodyText },
        html: { value: bodyHtml },
      },
      textBody: [{ partId: 'text', type: 'text/plain' }],
      htmlBody: [{ partId: 'html', type: 'text/html' }],
      ...(draftAttachments.length > 0 ? { attachments: draftAttachments } : {}),
    };

    if (body.draftId && typeof body.draftId === 'string' && body.draftId.trim()) {
      const draftId = body.draftId.trim();
      // Verify the target ID is an actual draft in the Drafts folder before replacing/destroying it
      const verifyRes = await callStalwartJmap([
        ['Email/get', { accountId, ids: [draftId], properties: ['id', 'mailboxIds', 'keywords'] }, 'dCheck'],
      ]);
      const existingMsg = verifyRes.find((r: any) => r[2] === 'dCheck')?.[1]?.list?.[0];
      const isValidDraft = Boolean(
        existingMsg &&
          existingMsg.keywords?.['$draft'] === true &&
          existingMsg.mailboxIds?.[draftsMailboxId] === true
      );
      if (existingMsg && !isValidDraft) {
        return NextResponse.json(
          { ok: false, error: 'Forbidden: Target message is not a draft.' },
          { status: 403 }
        );
      }

      // In JMAP RFC 8621, Email message body and headers are immutable.
      // Replacing a draft is done atomically: create the new draft and destroy the previous draft.
      const replaceRes = await callStalwartJmap([
        [
          'Email/set',
          {
            accountId,
            create: {
              d1: draftData,
            },
            ...(isValidDraft ? { destroy: [draftId] } : {}),
          },
          'dReplace',
        ],
      ]);

      const replaceData = replaceRes.find((r: any) => r[2] === 'dReplace')?.[1];
      const created = replaceData?.created?.d1;
      if (created?.id) {
        return NextResponse.json({ ok: true, draftId: created.id });
      }

      console.warn('[Draft replace] Failed to replace draft, falling back to fresh creation:', replaceData?.notCreated?.d1);
    }

    // Create new draft
    const createRes = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          create: {
            d1: draftData,
          },
        },
        'dNew',
      ],
    ]);

    const created = createRes.find((r: any) => r[2] === 'dNew')?.[1]?.created?.d1;
    if (!created?.id) {
      const desc = createRes.find((r: any) => r[2] === 'dNew')?.[1]?.notCreated?.d1?.description || 'Failed to save draft';
      return NextResponse.json({ ok: false, error: desc }, { status: 500 });
    }

    return NextResponse.json({ ok: true, draftId: created.id });
  } catch (err: any) {
    console.error('[POST /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to save draft' }, { status: 500 });
  }
}

/**
 * DELETE /api/mail/drafts
 * Discards a draft email from Stalwart.
 */
export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const session = verifySessionToken(token);
  if (!session || session.mfaPending || !session.mfaVerified) {
    return NextResponse.json({ ok: false, error: 'Unauthorized or MFA verification required' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { draftId } = body;
    if (!draftId || typeof draftId !== 'string') {
      return NextResponse.json({ ok: false, error: 'Missing draftId' }, { status: 400 });
    }

    const accountId = await resolveStalwartAccountId(session.email);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Verify target message is actually a draft before destroying it
    const checkRes = await callStalwartJmap([
      ['Email/get', { accountId, ids: [draftId.trim()], properties: ['id', 'keywords'] }, 'dChk'],
    ]);
    const targetMsg = checkRes.find((r: any) => r[2] === 'dChk')?.[1]?.list?.[0];
    if (!targetMsg) {
      return NextResponse.json({ ok: false, error: 'Draft not found' }, { status: 404 });
    }
    if (targetMsg.keywords?.['$draft'] !== true) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Target message is not a draft.' },
        { status: 403 }
      );
    }

    const delRes = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          destroy: [draftId.trim()],
        },
        'del',
      ],
    ]);
    const delResp = delRes.find((r: any) => r[2] === 'del')?.[1];
    if (delResp?.notDestroyed?.[draftId.trim()]) {
      const desc =
        delResp.notDestroyed[draftId.trim()]?.description ||
        delResp.notDestroyed[draftId.trim()]?.type ||
        'Mail server rejected draft deletion.';
      return NextResponse.json({ ok: false, error: String(desc) }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[DELETE /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to delete draft' }, { status: 500 });
  }
}
