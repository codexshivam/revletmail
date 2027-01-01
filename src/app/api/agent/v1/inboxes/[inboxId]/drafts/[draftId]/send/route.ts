import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  handleAgentError,
  jsonNoStore,
  logAgentEvent,
} from '@/lib/agent/access';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { submitOutboundMail } from '@/lib/mail-submission';

export const runtime = 'nodejs';

export async function POST(
  req: Request,
  context: { params: Promise<{ inboxId: string; draftId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:send');
    const { inboxId, draftId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) || !/^[a-zA-Z0-9_-]{1,255}$/.test(draftId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox or draft ID.' }, 400);
    }
    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; displayName: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const getRes = await callStalwartJmap([
      [
        'Email/get',
        {
          accountId,
          ids: [draftId],
          properties: ['id', 'to', 'cc', 'bcc', 'subject', 'textBody', 'htmlBody', 'bodyValues', 'inReplyTo', 'references'],
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
          maxBodyValueBytes: 65536,
        },
        'g',
      ],
    ]);
    const draft = getRes.methodResponses?.[0]?.[1]?.list?.[0];
    if (!draft) return jsonNoStore({ ok: false, error: 'Draft not found.' }, 404);

    const to: string[] = (draft.to || []).map((a: { email: string }) => a.email).filter(Boolean);
    const cc: string[] = (draft.cc || []).map((a: { email: string }) => a.email).filter(Boolean);
    const bcc: string[] = (draft.bcc || []).map((a: { email: string }) => a.email).filter(Boolean);
    if (!to.length) return jsonNoStore({ ok: false, error: 'Draft has no recipients.' }, 400);

    const allRecipients = [...to, ...cc, ...bcc];
    const check = await agentControl<{ remainingDaily: number }>({
      action: 'check_and_consume_send',
      hash: principal.hash,
      inboxId,
      recipients: allRecipients,
      subject: String(draft.subject || ''),
    });

    const bodyText = (draft.textBody || [])
      .map((p: { partId: string }) => draft.bodyValues?.[p.partId]?.value || '')
      .join('\n');
    const bodyHtml = (draft.htmlBody || [])
      .map((p: { partId: string }) => draft.bodyValues?.[p.partId]?.value || '')
      .join('\n');

    const result = await submitOutboundMail({
      channel: 'Agent',
      orgId: principal.orgId,
      actorUid: inbox.inboxId,
      ownerEmail: inbox.primaryEmail,
      accountId,
      fromEmail: inbox.primaryEmail,
      fromName: inbox.displayName || principal.agentName,
      to,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject: String(draft.subject || ''),
      bodyText: bodyText || '',
      bodyHtml: bodyHtml || undefined,
      inReplyTo: Array.isArray(draft.inReplyTo) ? draft.inReplyTo : undefined,
      references: Array.isArray(draft.references) ? draft.references : undefined,
    });

    if (!result.ok) {
      await agentControl({
        action: 'refund_send',
        hash: principal.hash,
        recipientCount: allRecipients.length,
      }).catch(() => {});
      return jsonNoStore(
        {
          ok: false,
          error: result.quarantined
            ? 'Message quarantined by organization policy.'
            : result.error || 'Could not send draft.',
        },
        result.status >= 400 && result.status < 600 ? result.status : 502
      );
    }

    await callStalwartJmap([['Email/set', { accountId, destroy: [draftId] }, 'd']]).catch(() => {});
    logAgentEvent(principal.hash, {
      eventAction: 'email.sent',
      status: 'ok',
      summary: `Sent draft from ${inbox.primaryEmail} to ${to[0]}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { draftId, emailId: result.emailId, to, subject: String(draft.subject || '') },
    });

    return jsonNoStore({
      ok: true,
      emailId: result.emailId,
      deliveryState: result.deliveryState,
      remainingDaily: check.remainingDaily,
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
