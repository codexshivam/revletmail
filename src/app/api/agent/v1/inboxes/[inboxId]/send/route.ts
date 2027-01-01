import { z } from 'zod';
import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
  logAgentEvent,
  readAgentJsonBody,
} from '@/lib/agent/access';
import { submitOutboundMail } from '@/lib/mail-submission';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';

export const runtime = 'nodejs';

const email = z.email().max(254).toLowerCase();
const sendSchema = z.object({
  to: z.array(email).min(1).max(50),
  cc: z.array(email).max(50).optional(),
  bcc: z.array(email).max(50).optional(),
  subject: z.string().max(500).regex(/^[^\r\n\0]*$/),
  bodyText: z.string().max(64_000),
  bodyHtml: z.string().max(128_000).optional(),
  replyToId: z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/).optional(),
  submissionId: z.string().regex(/^[\w-]{1,128}$/).optional(),
  attachments: z
    .array(
      z.object({
        blobId: z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/),
        name: z.string().min(1).max(200),
        type: z.string().min(1).max(120),
        size: z.number().int().min(0).max(10 * 1024 * 1024).optional(),
        verificationToken: z.string().max(1024).optional(),
      })
    )
    .max(10)
    .optional(),
});

async function resolveReplyHeaders(accountId: string | null | undefined, replyToId?: string) {
  if (!replyToId || !accountId) return {};
  const res = await callStalwartJmap([
    ['Email/get', { accountId, ids: [replyToId], properties: ['messageId', 'references'] }, 'r'],
  ]);
  const parent = res.methodResponses?.[0]?.[1]?.list?.[0];
  const msgId = parent?.messageId?.[0];
  if (!msgId || /[\r\n\0]/.test(msgId)) return {};
  const refs = Array.isArray(parent?.references)
    ? parent.references.filter((x: unknown): x is string => typeof x === 'string' && !/[\r\n\0]/.test(x))
    : [];
  return {
    inReplyTo: [msgId],
    references: [...refs, msgId].slice(-50),
  };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:send');
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }

    const parsed = sendSchema.safeParse(await readAgentJsonBody(req));
    if (!parsed.success) {
      return jsonNoStore({ ok: false, error: 'Invalid send payload.' }, 400);
    }

    const allRecipients = [
      ...parsed.data.to,
      ...(parsed.data.cc || []),
      ...(parsed.data.bcc || []),
    ];

    const check = await agentControl<{
      allowed: true;
      inboxId: string;
      inboxEmail: string;
      displayName: string;
      stalwartAccountId: string | null;
      remainingDaily: number;
    }>({
      action: 'check_and_consume_send',
      hash: principal.hash,
      inboxId,
      recipients: allRecipients,
      subject: parsed.data.subject,
    });

    const accountId = await resolveStalwartAccountIdForSession({
      email: check.inboxEmail,
      stalwartAccountId: check.stalwartAccountId || undefined,
    });

    const replyHeaders = await resolveReplyHeaders(accountId, parsed.data.replyToId).catch(() => ({}));

    const result = await submitOutboundMail({
      channel: 'Agent',
      orgId: principal.orgId,
      actorUid: check.inboxId,
      ownerEmail: check.inboxEmail,
      accountId,
      fromEmail: check.inboxEmail,
      fromName: check.displayName || principal.agentName,
      to: parsed.data.to,
      cc: parsed.data.cc,
      bcc: parsed.data.bcc,
      subject: parsed.data.subject,
      bodyText: parsed.data.bodyText,
      bodyHtml: parsed.data.bodyHtml,
      attachments: parsed.data.attachments,
      submissionId: parsed.data.submissionId,
      ...replyHeaders,
    });

    if (!result.ok) {
      await agentControl({
        action: 'refund_send',
        hash: principal.hash,
        recipientCount: allRecipients.length,
      }).catch(() => {});

      logAgentEvent(principal.hash, {
        eventAction: 'email.sent',
        status: result.quarantined ? 'blocked' : 'error',
        summary: result.quarantined
          ? `Email from ${check.inboxEmail} held by organization policy`
          : `Failed to send email from ${check.inboxEmail}`,
        inboxId: check.inboxId,
        inboxEmail: check.inboxEmail,
        metadata: { to: parsed.data.to, subject: parsed.data.subject },
      });
      return jsonNoStore(
        {
          ok: false,
          error: result.quarantined
            ? 'Message quarantined by organization policy.'
            : result.error || 'Send failed. Check mail policy and try again.',
        },
        result.status >= 400 && result.status < 600 ? result.status : 502
      );
    }

    logAgentEvent(principal.hash, {
      eventAction: 'email.sent',
      status: 'ok',
      summary: `Sent email from ${check.inboxEmail} to ${parsed.data.to[0]}${parsed.data.to.length > 1 ? ` +${parsed.data.to.length - 1}` : ''}`,
      inboxId: check.inboxId,
      inboxEmail: check.inboxEmail,
      metadata: {
        to: parsed.data.to,
        subject: parsed.data.subject,
        emailId: result.emailId,
        deliveryState: result.deliveryState,
        threaded: Boolean(parsed.data.replyToId),
      },
    });

    return jsonNoStore({
      ok: true,
      emailId: result.emailId,
      deliveryState: result.deliveryState,
      submissionId: result.submissionId,
      remainingDaily: check.remainingDaily,
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
