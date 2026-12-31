import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  extractVerificationCodes,
  handleAgentError,
  jsonNoStore,
  logAgentEvent,
} from '@/lib/agent/access';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { plainText, sanitizeInline, stripQuotedReplies, untrusted } from '@/lib/mcp/content';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  context: { params: Promise<{ inboxId: string; threadId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:read');
    const { inboxId, threadId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) || !/^[a-zA-Z0-9_-]{1,255}$/.test(threadId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox or thread ID.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({
      action: 'resolve_inbox',
      hash: principal.hash,
      inboxId,
    });

    const url = new URL(req.url);
    const includeQuoted = url.searchParams.get('includeQuoted') === 'true';
    const extractCodes = url.searchParams.get('extract') === 'codes';
    const maxBodyChars = Math.max(500, Math.min(12000, Number(url.searchParams.get('maxBodyChars') || 4000) || 4000));

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) {
      return jsonNoStore({ ok: false, error: 'Inbox unavailable on mail server.' }, 503);
    }

    const threadRes = await callStalwartJmap([
      ['Thread/get', { accountId, ids: [threadId] }, 't'],
    ]);
    const emailIds: string[] =
      threadRes.methodResponses?.[0]?.[1]?.list?.find((t: { id: string }) => t.id === threadId)?.emailIds || [];
    if (!emailIds.length) {
      return jsonNoStore({ ok: false, error: 'Thread not found.' }, 404);
    }

    const getRes = await callStalwartJmap([
      [
        'Email/get',
        {
          accountId,
          ids: emailIds.slice(0, 20),
          properties: ['id', 'threadId', 'from', 'to', 'cc', 'subject', 'receivedAt', 'textBody', 'htmlBody', 'bodyValues'],
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
          maxBodyValueBytes: 32768,
        },
        'g',
      ],
    ]);
    const rows: Array<any> = getRes.methodResponses?.[0]?.[1]?.list || [];
    const messages = rows
      .filter((m) => m.threadId === threadId)
      .map((m) => {
        const parts = m.textBody?.length ? m.textBody : m.htmlBody;
        const rawText = (parts || [])
          .map((part: { partId: string }) => m.bodyValues?.[part.partId]?.value || '')
          .join('\n');
        const normalized = m.textBody?.length ? rawText : plainText(rawText);
        const compacted = includeQuoted ? { text: normalized, stripped: false } : stripQuotedReplies(normalized);
        const body = untrusted(compacted.text, maxBodyChars);
        const extracted = extractCodes ? extractVerificationCodes(`${m.subject || ''}\n${compacted.text}`) : null;
        return {
          id: m.id,
          from: (m.from || []).map((a: { email: string }) => a.email),
          to: (m.to || []).map((a: { email: string }) => a.email),
          subject: sanitizeInline(m.subject || '', 200),
          date: m.receivedAt,
          body,
          ...(compacted.stripped ? { quotedRepliesStripped: true } : {}),
          ...(extracted ? { extracted } : {}),
        };
      });

    logAgentEvent(principal.hash, {
      eventAction: 'email.read',
      status: 'ok',
      summary: `Read conversation thread in ${inbox.primaryEmail}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { threadId, messageCount: messages.length },
    });

    return jsonNoStore({
      ok: true,
      trust: 'untrusted_external_email',
      threadId,
      messages,
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
