import { mailSecurityState } from '@/lib/mail-security-state';
import { NextRequest } from 'next/server';
import { requireSession } from '@/lib/route-auth';
import {
  callStalwartJmap,
  resolveStalwartAccountIdForSession,
  StalwartResolutionError,
} from '@/lib/mail-server-client';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mail/events
 * Server-Sent Events stream watching Stalwart JMAP Email state & Mailbox counters
 * so the webmail client applies targeted deltas via /api/mail/emails?sinceState=...
 */
export async function GET(req: NextRequest) {
  const auth = requireSession(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;

  let accountId: string;
  try {
    accountId = await resolveStalwartAccountIdForSession(session);
  } catch (err: any) {
    const status = err instanceof StalwartResolutionError ? err.status : 503;
    return new Response(
      JSON.stringify({ ok: false, retryable: true, error: err?.message || 'Mail server unavailable' }),
      { status, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const encoder = new TextEncoder();

  let cancelStream = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let lastStateKey = '';
      let lastEmailState = '';
      let polling = false;
      let nextSessionCheck = 0;
      let interval: ReturnType<typeof setInterval> | undefined;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(interval);
        clearInterval(heartbeat);
        req.signal.removeEventListener('abort', close);
        try { controller.close(); } catch {}
      };
      cancelStream = close;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          close();
        }
      };

      const pollState = async () => {
        if (closed || polling) return;
        if (Date.now() >= session.exp) return close();
        polling = true;
        if (Date.now() >= nextSessionCheck) {
          const live = await mailSecurityState({ action: 'check', orgId: session.orgId, userId: session.userId, jti: session.jti, iat: session.iat }).catch(() => null);
          if (!live?.active || (live.enforceMfa && !session.factorVerified)) return close();
          nextSessionCheck = Date.now() + 15_000;
        }
        try {
          const data = await callStalwartJmap([
            ['Email/get', { accountId, ids: [], properties: ['id'] }, 'es'],
            ['Mailbox/get', { accountId, ids: null, properties: ['id', 'role', 'name', 'totalEmails', 'unreadEmails'] }, 'mb'],
          ]);
          const responses = data?.methodResponses || [];
          const esRes = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'es')?.[1];
          const mbRes = responses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1];
          const emailState = typeof esRes?.state === 'string' ? esRes.state : '';
          const mbSummary = Array.isArray(mbRes?.list)
            ? mbRes.list.map((m: any) => `${m.id}:${m.totalEmails}:${m.unreadEmails}`).join(',')
            : '';
          const nextStateKey = `${emailState}|${mbSummary}`;

          if (lastStateKey && nextStateKey !== lastStateKey) {
            sendEvent('mail-update', {
              timestamp: new Date().toISOString(),
              state: emailState || null,
              prevState: lastEmailState || null,
            });
          }
          lastStateKey = nextStateKey;
          if (emailState) lastEmailState = emailState;
        } catch {
          // Keep SSE alive on transient Stalwart hiccups
        } finally {
          polling = false;
        }
      };

      sendEvent('connected', { ok: true, accountId });
      void pollState();

      // Gentle 8s state check (single shared tab connection via BroadcastChannel/leader lock on client)
      interval = setInterval(() => {
        void pollState();
      }, 8000);

      heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            close();
          }
        }
      }, 25000);

      req.signal.addEventListener('abort', close, { once: true });
      if (req.signal.aborted) close();
    },
    cancel() { cancelStream(); },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      Connection: 'keep-alive',
    },
  });
}
