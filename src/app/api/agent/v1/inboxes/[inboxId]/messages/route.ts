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
import { parseMailSearch } from '@/lib/mail-search-parser';
import { mailboxRole } from '@/lib/mail-folder-actions';
import { plainText, sanitizeInline } from '@/lib/mcp/content';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  context: { params: Promise<{ inboxId: string }> }
) {
  try {
    const principal = await authenticateAgent(req);
    assertAgentScope(principal, 'agent:read');
    const { inboxId } = await context.params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(inboxId)) {
      return jsonNoStore({ ok: false, error: 'Invalid inbox ID.' }, 400);
    }

    const { inbox } = await agentControl<{
      inbox: { inboxId: string; primaryEmail: string; stalwartAccountId: string | null };
    }>({
      action: 'resolve_inbox',
      hash: principal.hash,
      inboxId,
    });

    const url = new URL(req.url);
    const q = (url.searchParams.get('q') || 'in:inbox').slice(0, 1024);
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 20) || 20));
    const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get('offset') || 0) || 0));
    const extractCodes = url.searchParams.get('extract') === 'codes';

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) {
      return jsonNoStore({ ok: false, error: 'Inbox unavailable on mail server.' }, 503);
    }

    const mbRes = await callStalwartJmap([
      ['Mailbox/get', { accountId, ids: null, properties: ['id', 'role', 'name'] }, 'mb'],
    ]);
    const folders = mbRes.methodResponses?.[0]?.[1]?.list || [];
    const folderMap = new Map<string, Record<string, unknown>>();
    for (const f of folders) {
      for (const key of [f.name, f.role, mailboxRole(f)]) {
        if (key) folderMap.set(String(key).toLowerCase(), { inMailbox: f.id });
      }
    }

    const parsed = parseMailSearch(q, folderMap, inbox.primaryEmail);
    if ('error' in parsed) {
      return jsonNoStore({ ok: false, error: parsed.error }, 400);
    }
    const filter =
      parsed.conditions.length > 1
        ? { operator: 'AND', conditions: parsed.conditions }
        : parsed.conditions[0];

    const queryRes = await callStalwartJmap([
      [
        'Email/query',
        { accountId, filter, position: offset, limit, sort: [{ property: 'receivedAt', isAscending: false }] },
        'q',
      ],
    ]);
    const ids: string[] = queryRes.methodResponses?.[0]?.[1]?.ids || [];
    let messages: Array<Record<string, unknown>> = [];

    if (ids.length > 0) {
      const getRes = await callStalwartJmap([
        [
          'Email/get',
          {
            accountId,
            ids,
            properties: ['id', 'threadId', 'from', 'to', 'subject', 'receivedAt', 'preview', 'keywords'],
          },
          'g',
        ],
      ]);
      const list: Array<any> = getRes.methodResponses?.[0]?.[1]?.list || [];
      messages = list.map((m) => {
        const snippet = sanitizeInline(plainText(m.preview || ''), 240);
        const extracted = extractCodes ? extractVerificationCodes(`${m.subject || ''} ${snippet}`) : null;
        return {
          id: m.id,
          threadId: m.threadId,
          from: m.from?.[0]?.email || '',
          fromName: m.from?.[0]?.name ? sanitizeInline(m.from[0].name, 80) : undefined,
          subject: sanitizeInline(m.subject || '', 200),
          date: m.receivedAt,
          snippet,
          unread: !m.keywords?.$seen,
          ...(extracted ? { extracted } : {}),
        };
      });
    }

    logAgentEvent(principal.hash, {
      eventAction: 'email.read',
      status: 'ok',
      summary: `Listed ${messages.length} message(s) in ${inbox.primaryEmail}`,
      inboxId: inbox.inboxId,
      inboxEmail: inbox.primaryEmail,
      metadata: { query: q, count: messages.length },
    });

    return jsonNoStore({
      ok: true,
      trust: 'untrusted_external_email',
      inbox: inbox.primaryEmail,
      messages,
      nextOffset: ids.length === limit ? offset + limit : null,
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
