import {
  agentControl,
  assertAgentScope,
  authenticateAgent,
  extractVerificationCodes,
  handleAgentError,
  jsonNoStore,
} from '@/lib/agent/access';
import { callStalwartJmap, resolveStalwartAccountIdForSession } from '@/lib/mail-server-client';
import { plainText, sanitizeInline } from '@/lib/mcp/content';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

/**
 * GET /api/agent/v1/inboxes/[inboxId]/events
 * Real-time Server-Sent Events stream watching an agent inbox for new mail.
 * Auto-signals `event: reconnect` before Amplify's serverless timeout so SDKs
 * reconnect seamlessly with `?sinceState=...`.
 */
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

    const accountId = await resolveStalwartAccountIdForSession({
      email: inbox.primaryEmail,
      stalwartAccountId: inbox.stalwartAccountId || undefined,
    });
    if (!accountId) {
      return jsonNoStore({ ok: false, error: 'Inbox unavailable on mail server.' }, 503);
    }

    const url = new URL(req.url);
    const extractCodes = url.searchParams.get('extract') === 'codes';
    const encoder = new TextEncoder();
    let lastState = url.searchParams.get('sinceState') || '';
    let lastId = url.searchParams.get('sinceId') || '';
    const seenIds = new Set<string>(lastId ? [lastId] : []);
    let primed = Boolean(lastState);

    let cancelStream = () => {};
    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        let polling = false;
        let pollTimer: ReturnType<typeof setInterval> | undefined;
        let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
        let lifetimeTimer: ReturnType<typeof setTimeout> | undefined;

        const close = () => {
          if (closed) return;
          closed = true;
          clearInterval(pollTimer);
          clearInterval(heartbeatTimer);
          clearTimeout(lifetimeTimer);
          req.signal.removeEventListener('abort', close);
          try {
            controller.close();
          } catch {}
        };
        cancelStream = close;

        const emit = (event: string, data: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            close();
          }
        };

        const poll = async () => {
          if (closed || polling) return;
          polling = true;
          try {
            const stateRes = await callStalwartJmap([
              ['Email/get', { accountId, ids: [], properties: ['id'] }, 's'],
            ]);
            const sData = stateRes.methodResponses?.[0]?.[1];
            const currentState = typeof sData?.state === 'string' ? sData.state : '';
            if (!currentState) return;

            if (!primed || currentState !== lastState) {
              const queryRes = await callStalwartJmap([
                [
                  'Email/query',
                  {
                    accountId,
                    limit: 10,
                    sort: [{ property: 'receivedAt', isAscending: false }],
                  },
                  'q',
                ],
              ]);
              const ids: string[] = queryRes.methodResponses?.[0]?.[1]?.ids || [];

              if (!primed) {
                for (const id of ids) seenIds.add(id);
                if (ids[0]) lastId = ids[0];
                primed = true;
                lastState = currentState;
                emit('connected', { ok: true, inbox: inbox.primaryEmail, state: currentState, lastId });
                return;
              }

              const newIds = ids.filter((id) => !seenIds.has(id));
              if (newIds.length > 0) {
                const getRes = await callStalwartJmap([
                  [
                    'Email/get',
                    {
                      accountId,
                      ids: newIds,
                      properties: ['id', 'threadId', 'from', 'subject', 'receivedAt', 'preview'],
                    },
                    'g',
                  ],
                ]);
                const list: Array<any> = getRes.methodResponses?.[0]?.[1]?.list || [];
                for (const m of list) {
                  seenIds.add(m.id);
                  lastId = m.id;
                  const snippet = sanitizeInline(plainText(m.preview || ''), 240);
                  const subject = sanitizeInline(m.subject || '', 200);
                  const extracted = extractCodes
                    ? extractVerificationCodes(`${subject} ${snippet}`)
                    : undefined;
                  emit('email.received', {
                    id: m.id,
                    threadId: m.threadId,
                    from: m.from?.[0]?.email || '',
                    fromName: m.from?.[0]?.name ? sanitizeInline(m.from[0].name, 80) : undefined,
                    subject,
                    date: m.receivedAt,
                    snippet,
                    trust: 'untrusted_external_email',
                    ...(extracted ? { extracted } : {}),
                  });
                }
              }
              lastState = currentState;
            }
          } catch {
            // Keep stream alive; next tick retries.
          } finally {
            polling = false;
          }
        };

        req.signal.addEventListener('abort', close);
        if (primed) {
          emit('connected', { ok: true, inbox: inbox.primaryEmail, state: lastState });
        } else {
          try {
            controller.enqueue(encoder.encode(': stream-open\n\n'));
          } catch {
            close();
            return;
          }
        }
        void poll();
        pollTimer = setInterval(() => void poll(), 2500);
        heartbeatTimer = setInterval(() => emit('heartbeat', { ts: Date.now() }), 15000);
        lifetimeTimer = setTimeout(() => {
          emit('reconnect', { state: lastState, lastId });
          close();
        }, 23000);
      },
      cancel() {
        cancelStream();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    return handleAgentError(err);
  }
}
