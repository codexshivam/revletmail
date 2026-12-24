import type { MailUserSession } from '@/lib/session';
import { NextResponse } from 'next/server';
import { getMailSubjectError } from '@/lib/mail-subject';
import { evaluateOutboundGovernance } from '@/lib/governance-engine';
import {
  MAX_SES_RECIPIENTS,
  fitsOutboundMessageSize,
  resolveAuthoritativeAttachments,
  rewriteInlineImagesToCid,
  verifyLiveSenderAuthorization,
} from '@/lib/mail-submission';
import { resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';

export function getControlPlaneConfig() {
  return {
    url: (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, ''),
    secret: (process.env.REVLET_MAIL_INTERNAL_SECRET || '').trim(),
  };
}

export async function scheduleMail(session: Pick<MailUserSession, "orgId" | "userId" | "email" | "stalwartAccountId" | "aliases">, body: Record<string, any>, mcpTokenHash?: string) {
  const { url, secret } = getControlPlaneConfig();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Scheduled Send is unavailable. Try again.' }, { status: 500 });
  }

  try {
    const suppliedSubject = typeof body.subject === 'string' ? body.subject : '';
    const subjectError = getMailSubjectError(suppliedSubject);
    if (subjectError) {
      return NextResponse.json({ ok: false, error: subjectError }, { status: 400 });
    }
    const fromEmail = String(body.fromEmail || session.email).trim().toLowerCase();

    // Check live mailbox & sender permissions against Revlet Control Plane
    const liveAuth = await verifyLiveSenderAuthorization({
      orgId: session.orgId,
      userId: session.userId,
      ownerEmail: session.email,
      requestedFromEmail: fromEmail,
    });
    if (!liveAuth.ok) {
      return NextResponse.json({ ok: false, error: liveAuth.error }, { status: liveAuth.status });
    }

    const to = Array.isArray(body.to) ? body.to.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];
    const cc = Array.isArray(body.cc) ? body.cc.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];
    const bcc = Array.isArray(body.bcc) ? body.bcc.filter((x: unknown) => typeof x === 'string' && x.includes('@')) : [];

    const recipientCount = new Set([...to, ...cc, ...bcc].map(address => address.trim().toLowerCase())).size;
    if (recipientCount > MAX_SES_RECIPIENTS) {
      return NextResponse.json({ ok: false, error: `Use no more than ${MAX_SES_RECIPIENTS} recipients per message.` }, { status: 400 });
    }
    if (recipientCount === 0) {
      return NextResponse.json(
        { ok: false, error: 'At least one recipient (To, Cc, or Bcc) is required.' },
        { status: 400 }
      );
    }

    const sendAtDate = new Date(body.sendAt);
    if (!Number.isFinite(sendAtDate.getTime()) || sendAtDate.getTime() <= Date.now()) {
      return NextResponse.json({ ok: false, error: 'Choose a time in the future.' }, { status: 400 });
    }

    const subject = suppliedSubject.trim() || '(No Subject)';
    const bodyText = String(body.bodyText || '');

    // Verify attachment ownership, size, and type from signed tokens or Stalwart blob store
    const accountId = await resolveStalwartAccountIdForSession(session);
    if (!accountId) {
      return NextResponse.json(
        { ok: false, error: `Mailbox (${session.email}) not found on mail server.` },
        { status: 404 }
      );
    }
    const attResult = await resolveAuthoritativeAttachments({
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
      accountId,
      ownerEmail: session.email,
    });
    if (!attResult.ok) {
      return NextResponse.json({ ok: false, error: attResult.error }, { status: attResult.status });
    }
    const attachments = attResult.attachments;

    const bodyHtml = rewriteInlineImagesToCid(String(body.bodyHtml || ''), attachments);

    // Enforce DLP and transport rules at scheduling time using verified metadata
    const gov = await evaluateOutboundGovernance({
      orgId: session.orgId,
      actorUid: session.userId || session.email,
      senderEmail: fromEmail,
      recipients: [...to, ...cc, ...bcc],
      to,
      cc,
      bcc,
      subject,
      bodyText,
      bodyHtml,
      attachments,
    });
    if (gov.policyUnavailable) {
      return NextResponse.json(
        {
          ok: false,
          error: gov.blockReason || 'Organization mail policy could not be verified. Try again shortly.',
          retryable: true,
        },
        { status: 503 }
      );
    }
    if (!gov.allowed) {
      return NextResponse.json(
        {
          ok: false,
          quarantined: Boolean(gov.quarantined),
          error: gov.blockReason || 'Message blocked by organization governance policy.',
        },
        { status: 403 }
      );
    }

    if (!fitsOutboundMessageSize(gov.bodyText, gov.bodyHtml, subject, recipientCount, attachments)) {
      return NextResponse.json({ ok: false, error: 'This message is too large once encoded. Reduce attachments or the message body.' }, { status: 413 });
    }

    const persistRes = await fetch(`${url}/api/mail/v1/scheduled`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        orgId: session.orgId,
        actorUid: session.userId || session.email,
        ownerEmail: session.email.toLowerCase(),
        mcpTokenHash,
        fromEmail,
        fromName: String(body.fromName || liveAuth.displayName || session.email.split('@')[0] || fromEmail),
        to,
        cc,
        bcc,
        subject,
        bodyText: gov.bodyText,
        bodyHtml: gov.bodyHtml,
        inReplyTo: Array.isArray(body.inReplyTo) ? body.inReplyTo.filter((v: unknown) => typeof v === 'string').slice(0, 40) : [],
        references: Array.isArray(body.references) ? body.references.filter((v: unknown) => typeof v === 'string').slice(0, 80) : [],
        attachments,
        sendAt: sendAtDate.toISOString(),
        timeZone: typeof body.timeZone === 'string' ? body.timeZone.slice(0, 64) : 'UTC',
        submissionId: typeof body.submissionId === 'string' ? body.submissionId.slice(0, 128) : undefined,
        draftId: typeof body.draftId === 'string' && body.draftId.trim() ? body.draftId.trim() : null,
      }),
      signal: AbortSignal.timeout(6000),
    });

    const persistData = await persistRes.json().catch(() => ({}));
    if (!persistRes.ok || persistData?.ok !== true || typeof persistData.scheduled?.id !== 'string' || !persistData.scheduled.id.trim()) {
      return NextResponse.json(
        { ok: false, error: persistData?.error || 'Could not confirm scheduling. Check Scheduled before trying again.' },
        { status: persistRes.status >= 400 ? persistRes.status : 502 }
      );
    }

    return NextResponse.json({ ok: true, id: persistData.scheduled?.id });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: 'Failed to schedule email' },
      { status: 500 }
    );
  }
}
