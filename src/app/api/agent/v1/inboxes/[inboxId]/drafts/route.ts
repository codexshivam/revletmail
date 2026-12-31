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
import { saveMailDraft } from '@/lib/mail-drafts';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { plainText, sanitizeInline } from '@/lib/mcp/content';

export const runtime = 'nodejs';

const email = z.email().max(254).toLowerCase();
const draftSchema = z.object({
  to: z.array(email).min(1).max(50),
  cc: z.array(email).max(50).optional(),
  bcc: z.array(email).max(50).optional(),
  subject: z.string().max(500).regex(/^[^\r\n\0]*$/),
  bodyText: z.string().max(64_000),
  bodyHtml: z.string().max(128_000).optional(),
  replyToId: z.string().regex(/^[a-zA-Z0-9_-]{1,255}$/).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    if (!principal.scopes.includes('agent:read') && !principal.scopes.includes('agent:draft')) {
      return jsonNoStore({ ok: false, error: 'Missing permission to list drafts.' }, 403);
    }
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }
    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({ action: 'resolve_inbox', hash: principal.hash, inboxId });

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) return jsonNoStore({ ok: false, error: 'Inbox unavailable.' }, 503);

    const mbRes = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null, properties: ['id', 'role', 'name'] }, 'mb'],
    ]);
    const draftsFolder = (mbRes.methodResponses?.[0]?.[1]?.list || []).find(
      (f: { role?: string; name?: string }) =>
        String(f.role || '').toLowerCase() === 'drafts' || String(f.name || '').toLowerCase() === 'drafts'
    );
    if (!draftsFolder?.id) return jsonNoStore({ ok: true, drafts: [] });

    const qRes = await callStalwartJmap([
      ['Email/query', { accountId, filter: { inMailbox: draftsFolder.id }, limit: 50, sort: [{ property: 'receivedAt', isAscending: false }] }, 'q'],
    ]);
    const ids: string[] = qRes.methodResponses?.[0]?.[1]?.ids || [];
    if (!ids.length) return jsonNoStore({ ok: true, drafts: [] });

    const getRes = await callStalwartJmap([
      ['Email/get', { accountId, ids, properties: ['id', 'threadId', 'to', 'cc', 'subject', 'receivedAt', 'preview'] }, 'g'],
    ]);
    const drafts = (getRes.methodResponses?.[0]?.[1]?.list || []).map((d: any) => ({
      id: d.id,
      threadId: d.threadId,
      to: (d.to || []).map((a: { email: string }) => a.email),
      cc: (d.cc || []).map((a: { email: string }) => a.email),
      subject: sanitizeInline(d.subject || '', 200),
      snippet: sanitizeInline(plainText(d.preview || ''), 240),
      updatedAt: d.receivedAt,
    }));
    return jsonNoStore({ ok: true, drafts });
  } catch (err) {
    return handleAgentError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:draft');
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }

    const parsed = draftSchema.safeParse(await readAgentJsonBody(req));
    if (!parsed.success) {
      return jsonNoStore({ ok: false, error: 'Invalid draft payload.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({
      action: 'resolve_inbox',
      hash: principal.hash,
      inboxId,
    });

    let replyHeaders: { inReplyTo?: string[]; references?: string[] } = {};
    if (parsed.data.replyToId) {
      const accountId = await resolveStalwartAccountIdForSession({
        email: inbox.primaryEmail,
        stalwartAccountId: inbox.stalwartAccountId || undefined,
      }).catch(() => null);
      if (accountId) {
        const res = await callStalwartJmap([
          ['Email/get', { accountId, ids: [parsed.data.replyToId], properties: ['messageId', 'references'] }, 'r'],
        ]).catch(() => null);
        const parent = res?.methodResponses?.[0]?.[1]?.list?.[0];
        const msgId = parent?.messageId?.[0];
        if (msgId && !/[\r\n\0]/.test(msgId)) {
          const refs = Array.isArray(parent?.references)
            ? parent.references.filter((x: unknown): x is string => typeof x === 'string' && !/[\r\n\0]/.test(x))
            : [];
          replyHeaders = { inReplyTo: [msgId], references: [...refs, msgId].slice(-50) };
        }
      }
    }

    const response = await saveMailDraft(
      {
        orgId: principal.orgId,
        userId: principal.agentId,
        email: inbox.primaryEmail,
        stalwartAccountId: inbox.stalwartAccountId || undefined,
      },
      {
        ...parsed.data,
        ...replyHeaders,
        fromEmail: inbox.primaryEmail,
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return jsonNoStore({ ok: false, error: data?.error || 'Could not save draft.' }, response.status);
    }

    logAgentEvent(principal.hash, {
      eventAction: 'email.drafted',
      status: 'ok',
      summary: `Saved draft in ${inbox.primaryEmail} for ${parsed.data.to[0]}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { to: parsed.data.to, subject: parsed.data.subject, draftId: data.draftId },
    });

    return jsonNoStore({ ok: true, draftId: data.draftId }, 201);
  } catch (err) {
    return handleAgentError(err);
  }
}
