import { normalizeAddress, sharedMailboxAddresses } from '@/lib/mail-address-access';
import type { MailUserSession } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthoritativeAttachments, verifyLiveSenderAuthorization } from '@/lib/mail-submission';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import { getMailSubjectError } from '@/lib/mail-subject';
import { mailboxRole } from '@/lib/mail-folder-actions';
import { fetchOrgGovernancePolicy } from '@/lib/governance-engine';
import {
  callStalwartJmap as callStalwartJmapRaw,
  resolveStalwartAccountIdForSession,
} from '@/lib/mail-server-client';

async function checkDraftLegalHold(session: MailUserSession, storedFrom: unknown, nextFrom?: string) {
  const policy = await fetchOrgGovernancePolicy(session.orgId, { fresh: true });
  if (!policy) {
    return NextResponse.json({ ok: false, error: 'Retention policy unavailable.' }, { status: 503 });
  }
  const addresses = new Set([session.email, ...(session.aliases ?? [])].map(normalizeAddress));
  const draftSenders = [
    ...(Array.isArray(storedFrom) ? storedFrom.map(sender => normalizeAddress(sender?.email)) : []),
    normalizeAddress(nextFrom),
  ].filter(Boolean);
  for (const from of draftSenders) {
    addresses.add(from);
    for (const grant of session.sharedMailboxes ?? []) {
      const identities = sharedMailboxAddresses(grant);
      if (identities.includes(from)) identities.forEach(address => addresses.add(address));
    }
  }
  if (
    policy.legalHolds.some(
      (hold) =>
        hold.status.toLowerCase() === 'active' &&
        (hold.holdAllMailboxes ||
          !hold.custodianEmails?.length ||
          hold.custodianEmails.some((email) => email === '*' || addresses.has(email.toLowerCase())))
    )
  ) {
    return NextResponse.json({ ok: false, error: 'This mailbox is under legal hold.' }, { status: 403 });
  }
  return null;
}

async function callStalwartJmap(methodCalls: [string, Record<string, unknown>, string][]) {
  const data = await callStalwartJmapRaw(methodCalls);
  return data.methodResponses || [];
}

function accountResult(responses: Awaited<ReturnType<typeof callStalwartJmap>>, method: string, tag: string, accountId: string) {
  const result = responses.find(response => response[0] === method && response[2] === tag)?.[1];
  return result?.accountId === accountId ? result : null;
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
    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    const mbRes = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null, properties: ['id', 'role', 'name', 'parentId'] }, 'mb'],
    ]);
    const mailboxData = mbRes.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1];
    if (mailboxData?.accountId !== accountId || !Array.isArray(mailboxData.list)) {
      return NextResponse.json({ ok: false, error: 'Could not verify the Drafts folder. Try again.' }, { status: 503 });
    }

    const mailboxes = mailboxData.list as Parameters<typeof mailboxRole>[0][];
    const assigned = mailboxes.filter((mailbox) => mailbox.role === 'drafts');
    const candidates = assigned.length ? assigned : mailboxes.filter((mailbox) => mailboxRole(mailbox) === 'drafts');
    const draftsMailboxId = candidates.length === 1 ? candidates[0].id : undefined;
    if (typeof draftsMailboxId !== 'string' || !draftsMailboxId.trim()) {
      return NextResponse.json({ ok: false, error: 'No unique Drafts folder is available. Your draft could not be saved.' }, { status: 503 });
    }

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

    const requestedFrom =
      typeof body.fromEmail === 'string' && body.fromEmail.trim()
        ? body.fromEmail.trim().toLowerCase()
        : session.email.toLowerCase();
    if (requestedFrom !== session.email.toLowerCase()) {
      const grant = await verifyLiveSenderAuthorization({
        orgId: session.orgId, userId: session.userId, ownerEmail: session.email, requestedFromEmail: requestedFrom,
      });
      if (!grant.ok) return NextResponse.json({ ok: false, error: grant.error }, { status: grant.status });
    }
    const senderEmail = requestedFrom;
    const senderName = (typeof body.fromName === 'string' && body.fromName.trim()) || session.email.split('@')[0];
    const bodyText = typeof body.bodyText === 'string' ? body.bodyText : '';
    const bodyHtml =
      typeof body.bodyHtml === 'string' && body.bodyHtml.trim()
        ? body.bodyHtml
        : `<div style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap;">${escapeHtml(
            bodyText
          )}</div>`;

    const verified = await resolveAuthoritativeAttachments({
      accountId, ownerEmail: session.email, attachments: Array.isArray(body.attachments) ? body.attachments : [],
    });
    if (!verified.ok) return NextResponse.json({ ok: false, error: verified.error }, { status: verified.status });
    const draftAttachments = verified.attachments.map(({ blobId, type, name, cid, disposition }) => ({
      blobId, type, name, disposition, ...(cid ? { cid } : {}),
    }));

    const draftData = {
      mailboxIds: { [draftsMailboxId]: true },
      keywords: { $seen: true, $draft: true },
      from: [{ name: senderName, email: senderEmail }],
      to: toObjs,
      ...(ccObjs.length > 0 ? { cc: ccObjs } : {}),
      ...(bccObjs.length > 0 ? { bcc: bccObjs } : {}),
      ...(Array.isArray(body.inReplyTo) ? { inReplyTo: body.inReplyTo.filter((value: unknown) => typeof value === 'string' && !/[\r\n]/.test(value)).slice(0, 50) } : {}),
      ...(Array.isArray(body.references) ? { references: body.references.filter((value: unknown) => typeof value === 'string' && !/[\r\n]/.test(value)).slice(0, 50) } : {}),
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
        ['Email/get', { accountId, ids: [draftId], properties: ['id', 'mailboxIds', 'keywords', 'from'] }, 'dCheck'],
      ]);
      const verification = accountResult(verifyRes, 'Email/get', 'dCheck', accountId);
      const existingMsg = verification?.list?.find((message: { id: string }) => message.id === draftId);
      if (!verification?.state || (!existingMsg && !verification.notFound?.includes(draftId))) {
        return NextResponse.json({ ok: false, error: 'Could not verify the previous draft.' }, { status: 502 });
      }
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

      if (isValidDraft) {
        const holdErr = await checkDraftLegalHold(session, existingMsg?.from, senderEmail);
        if (holdErr) return holdErr;
      }

      // Create the new draft first so the previous version is never lost on failure.
      const createNewRes = await callStalwartJmap([
        ['Email/set', { accountId, ifInState: verification.state, create: { d1: draftData } }, 'dCreateNew'],
      ]);
      if (createNewRes.some(([method, data, tag]) =>
        method === 'error' && tag === 'dCreateNew' && data?.type === 'stateMismatch')) {
        return NextResponse.json({ ok: false, error: 'Mailbox changed while saving the draft. Try again.' }, { status: 409 });
      }
      const createData = accountResult(createNewRes, 'Email/set', 'dCreateNew', accountId);
      const created = createData?.created?.d1;
      if (!created?.id) {
        return NextResponse.json(
          { ok: false, error: 'Failed to save draft.' },
          { status: 500 }
        );
      }

      if (isValidDraft) {
        if (!createData?.newState) return NextResponse.json({ ok: true, previousDraftRetained: true, draftId: created.id });
        const destroyOldRes = await callStalwartJmap([
          ['Email/set', { accountId, ifInState: createData.newState, destroy: [draftId] }, 'dDestroyOld'],
        ]).catch(() => []);
        const destroyData = accountResult(destroyOldRes, 'Email/set', 'dDestroyOld', accountId);
        if (!Array.isArray(destroyData?.destroyed) || !destroyData.destroyed.includes(draftId)) {
          return NextResponse.json(
            { ok: true, previousDraftRetained: true, draftId: created.id }
          );
        }
      }
      return NextResponse.json({ ok: true, draftId: created.id });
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

    const created = accountResult(createRes, 'Email/set', 'dNew', accountId)?.created?.d1;
    if (!created?.id) {
      return NextResponse.json({ ok: false, error: 'Failed to save draft.' }, { status: 502 });
    }

    return NextResponse.json({ ok: true, draftId: created.id });
  } catch (err: any) {
    console.error('[POST /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: 'Failed to save draft' }, { status: 500 });
  }
}

/**
 * DELETE /api/mail/drafts
 * Discards a draft email from Stalwart.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  try {
    const body = await req.json().catch(() => ({}));
    const draftId = typeof body.draftId === 'string' ? body.draftId.trim() : '';
    if (!draftId) {
      return NextResponse.json({ ok: false, error: 'Missing draftId' }, { status: 400 });
    }

    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json({ ok: false, error: 'Mailbox not found on server' }, { status: 404 });
    }

    // Verify target message is actually a draft before destroying it
    const checkRes = await callStalwartJmap([
      ['Email/get', { accountId, ids: [draftId], properties: ['id', 'keywords', 'from'] }, 'dChk'],
    ]);
    const verification = accountResult(checkRes, 'Email/get', 'dChk', accountId);
    if (!verification?.state || !Array.isArray(verification.list)) {
      return NextResponse.json({ ok: false, error: 'Could not verify the requested draft.' }, { status: 502 });
    }
    const targetMsg = verification.list.find((message: { id: string }) => message.id === draftId);
    if (!targetMsg) {
      return NextResponse.json({ ok: false, error: 'Draft not found' }, { status: 404 });
    }
    if (targetMsg.keywords?.['$draft'] !== true) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: Target message is not a draft.' },
        { status: 403 }
      );
    }

    const holdErr = await checkDraftLegalHold(session, targetMsg?.from);
    if (holdErr) return holdErr;

    const delRes = await callStalwartJmap([
      [
        'Email/set',
        {
          accountId,
          ifInState: verification.state,
          destroy: [draftId],
        },
        'del',
      ],
    ]);
    if (delRes.some(([method, data, tag]) => method === 'error' && tag === 'del' && data?.type === 'stateMismatch')) {
      return NextResponse.json({ ok: false, error: 'Mailbox changed while deleting the draft. Try again.' }, { status: 409 });
    }
    const delResp = accountResult(delRes, 'Email/set', 'del', accountId);
    if (
      delResp?.notDestroyed?.[draftId] ||
      !Array.isArray(delResp?.destroyed) ||
      !delResp.destroyed.includes(draftId)
    ) {
      return NextResponse.json({ ok: false, error: 'Mail server rejected draft deletion.' }, { status: 502 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[DELETE /api/mail/drafts] Error:', err);
    return NextResponse.json({ ok: false, error: 'Failed to delete draft' }, { status: 500 });
  }
}
