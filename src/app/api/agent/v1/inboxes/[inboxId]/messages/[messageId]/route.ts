import { z } from 'zod';
import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  extractVerificationCodes,
  handleAgentError,
  jsonNoStore,
  logAgentEvent,
  readAgentJsonBody,
} from '@/lib/agent/access';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { moveMailMessages } from '@/lib/mail-folder-actions';
import { metadata, plainText, sanitizeInline, stripQuotedReplies, untrusted } from '@/lib/mcp/content';

export const runtime = 'nodejs';

const labelRe = /^[a-zA-Z0-9._-]{1,48}$/;
const patchSchema = z.object({
  action: z.enum(['read', 'unread', 'star', 'unstar', 'archive', 'move']).optional(),
  folder: z.enum(['inbox', 'archive', 'spam', 'trash']).optional(),
  addLabels: z.array(z.string().regex(labelRe)).max(10).optional(),
  removeLabels: z.array(z.string().regex(labelRe)).max(10).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ inboxId: string; messageId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:read');
    const { inboxId, messageId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) || !/^[a-zA-Z0-9_-]{1,255}$/.test(messageId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox or message ID.' }, 400);
    }
    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const url = new URL(req.url);
    const includeQuoted = url.searchParams.get('includeQuoted') === 'true';
    const extractCodes = url.searchParams.get('extract') === 'codes';
    const maxBodyChars = Math.max(500, Math.min(24000, Number(url.searchParams.get('maxBodyChars') || 8000) || 8000));

    const res = await callStalwartJmap([
      [
        'Email/get',
        {
          accountId,
          ids: [messageId],
          properties: ['id', 'threadId', 'from', 'to', 'cc', 'subject', 'receivedAt', 'keywords', 'attachments', 'textBody', 'htmlBody', 'bodyValues'],
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
          maxBodyValueBytes: 65536,
        },
        'm',
      ],
    ]);
    const m = res.methodResponses?.[0]?.[1]?.list?.[0];
    if (!m) return jsonNoStore({ ok: false, error: 'Message not found.' }, 404);

    const parts = m.textBody?.length ? m.textBody : m.htmlBody;
    const rawText = (parts || []).map((p: { partId: string }) => m.bodyValues?.[p.partId]?.value || '').join('\n');
    const normalized = m.textBody?.length ? rawText : plainText(rawText);
    const compacted = includeQuoted ? { text: normalized, stripped: false } : stripQuotedReplies(normalized);
    const body = untrusted(compacted.text, maxBodyChars);
    const extracted = extractCodes ? extractVerificationCodes(`${m.subject || ''}\n${compacted.text}`) : undefined;

    return jsonNoStore({
      ok: true,
      trust: 'untrusted_external_email',
      message: {
        id: m.id,
        threadId: m.threadId,
        from: (m.from || []).map((a: { email: string }) => a.email),
        to: (m.to || []).map((a: { email: string }) => a.email),
        cc: (m.cc || []).map((a: { email: string }) => a.email),
        subject: sanitizeInline(m.subject || '', 200),
        date: m.receivedAt,
        unread: !m.keywords?.$seen,
        flagged: Boolean(m.keywords?.$flagged),
        labels: Object.keys(m.keywords || {}).filter((k) => !k.startsWith('$') && m.keywords[k]),
        body,
        ...(compacted.stripped ? { quotedRepliesStripped: true } : {}),
        attachments: (m.attachments || []).map(metadata),
        ...(extracted ? { extracted } : {}),
      },
    });
  } catch (err) {
    return handleAgentError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ inboxId: string; messageId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:write');
    const { inboxId, messageId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId) || !/^[a-zA-Z0-9_-]{1,255}$/.test(messageId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox or message ID.' }, 400);
    }
    const raw = await readAgentJsonBody(req);
    const parsed = patchSchema.safeParse(raw);
    if (!parsed.success) return jsonNoStore({ ok: false, error: 'Invalid update payload.' }, 400);

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const { action, folder, addLabels, removeLabels } = parsed.data;
    if (action === 'archive' || action === 'move') {
      const target = action === 'archive' ? 'archive' : folder;
      if (!target) return jsonNoStore({ ok: false, error: 'Destination folder required.' }, 400);
      await moveMailMessages({ accountId, ids: [messageId], folder: target });
    }

    const patch: Record<string, boolean | null> = {};
    if (action === 'read') patch['keywords/$seen'] = true;
    if (action === 'unread') patch['keywords/$seen'] = null;
    if (action === 'star') patch['keywords/$flagged'] = true;
    if (action === 'unstar') patch['keywords/$flagged'] = null;
    for (const label of addLabels || []) patch[`keywords/${label.toLowerCase()}`] = true;
    for (const label of removeLabels || []) patch[`keywords/${label.toLowerCase()}`] = null;

    if (Object.keys(patch).length > 0) {
      await callStalwartJmap([
        ['Email/set', { accountId, update: { [messageId]: patch } }, 'u'],
      ]);
    }
    logAgentEvent(principal.hash, {
      eventAction: 'email.updated',
      status: 'ok',
      summary: `Updated message in ${inbox.primaryEmail}${action ? ` (${action})` : ''}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { messageId, ...parsed.data },
    });
    return jsonNoStore({ ok: true, id: messageId });
  } catch (err) {
    return handleAgentError(err);
  }
}
