import { mailSecurityState } from '@/lib/mail-security-state';
import { NextRequest } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';
import {
  callStalwartJmap,
  resolveStalwartAccountIdForSession,
  StalwartResolutionError,
} from '@/lib/mail-server-client';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

/**
 * GET /api/mail/events
 * Server-Sent Events stream watching Stalwart JMAP Email state & Mailbox counters
 * so the webmail client applies targeted deltas via /api/mail/emails?sinceState=...
 */
export async function GET(req: NextRequest) {
  try {
  const auth = await requireLiveMailSession(req);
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
      let pollFailed = false;
      let nextSessionCheck = 0;
      let interval: ReturnType<typeof setInterval> | undefined;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let maxLifetimeTimer: ReturnType<typeof setTimeout> | undefined;
      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(interval);
        clearInterval(heartbeat);
        if (maxLifetimeTimer) clearTimeout(maxLifetimeTimer);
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
          nextSessionCheck = Date.now() + 60_000;
        }
        try {
          const data = await callStalwartJmap([
            ['Email/get', { accountId, ids: [], properties: ['id'] }, 'es'],
            ['Mailbox/get', { accountId, ids: null, properties: ['id', 'role', 'name', 'totalEmails', 'unreadEmails'] }, 'mb'],
          ]);
          const responses = Array.isArray(data?.methodResponses) ? data.methodResponses : [];
          const esRes = responses.find((r: any) => r[0] === 'Email/get' && r[2] === 'es')?.[1];
          const mbRes = responses.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'mb')?.[1];
          if (esRes?.accountId !== accountId || typeof esRes.state !== 'string' || !esRes.state
            || mbRes?.accountId !== accountId || !Array.isArray(mbRes.list)) {
            throw new Error('Incomplete JMAP mailbox state');
          }
          const emailState = esRes.state;
          const counters = mbRes.list.map((mailbox: { id: string; totalEmails: number; unreadEmails: number }) => {
            if (!mailbox || typeof mailbox.id !== 'string'
              || !Number.isSafeInteger(mailbox.totalEmails) || !Number.isSafeInteger(mailbox.unreadEmails)) {
              throw new Error('Invalid JMAP mailbox counters');
            }
            return JSON.stringify([mailbox.id, mailbox.totalEmails, mailbox.unreadEmails]);
          });
          const nextStateKey = JSON.stringify([emailState, counters.sort()]);
          pollFailed = false;

          if (lastStateKey && nextStateKey !== lastStateKey) {
            sendEvent('mail-update', {
              timestamp: new Date().toISOString(),
              state: emailState,
              prevState: lastEmailState,
            });
          }
          lastStateKey = nextStateKey;
          lastEmailState = emailState;
        } catch {
          if (!pollFailed) console.warn('[Mail events] JMAP state poll failed. Retrying on the next poll.');
          pollFailed = true;
        } finally {
          polling = false;
        }
      };

      sendEvent('connected', { ok: true, accountId });
      void pollState();

      // 20s state check (single shared tab connection via BroadcastChannel/leader lock on client)
      interval = setInterval(() => {
        void pollState();
      }, 20_000);

      heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            close();
          }
        }
      }, 25000);

      // Close cleanly before serverless gateway timeout (~28s) to avoid HTTP 500/504
      maxLifetimeTimer = setTimeout(() => {
        sendEvent('stream-end', { reason: 'rotate' });
        close();
      }, 22_000);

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
  } catch {
    return new Response(
      JSON.stringify({ ok: false, retryable: true, error: 'Event stream unavailable' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
