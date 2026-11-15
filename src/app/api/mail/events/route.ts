import { NextRequest } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import { callStalwartJmap, resolveStalwartAccountId } from '@/lib/mail-server-client';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mail/events
 * Server-Sent Events stream checking Stalwart JMAP Email/Mailbox state changes
 * so the webmail client updates immediately without blind polling.
 */
export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const accountId = await resolveStalwartAccountId(session.email);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let lastStateKey = '';

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      const pollState = async () => {
        if (closed || !accountId) return;
        try {
          const data = await callStalwartJmap([
            ['Email/query', { accountId, sort: [{ property: 'receivedAt', isAscending: false }], limit: 1 }, 'q'],
            ['Mailbox/get', { accountId, ids: null, properties: ['id', 'totalEmails', 'unreadEmails'] }, 'mb'],
          ]);
          const responses = data?.methodResponses || [];
          const qRes = responses.find((r: any) => r[0] === 'Email/query' && r[2] === 'q')?.[1];
          const mbRes = responses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1];
          const topId = qRes?.ids?.[0] || '';
          const mbSummary = Array.isArray(mbRes?.list)
            ? mbRes.list.map((m: any) => `${m.id}:${m.totalEmails}:${m.unreadEmails}`).join(',')
            : '';
          const nextStateKey = `${qRes?.queryState || ''}|${topId}|${mbSummary}`;

          if (lastStateKey && nextStateKey !== lastStateKey) {
            sendEvent('mail-update', {
              timestamp: new Date().toISOString(),
              topId,
            });
          }
          lastStateKey = nextStateKey;
        } catch {
          // Keep SSE alive on transient Stalwart hiccups
        }
      };

      sendEvent('connected', { ok: true, accountId: accountId || null });
      await pollState();

      const interval = setInterval(() => {
        void pollState();
      }, 3000);

      const heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            closed = true;
          }
        }
      }, 20000);

      req.signal.addEventListener('abort', () => {
        closed = true;
        clearInterval(interval);
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
