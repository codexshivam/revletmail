import { createHash, timingSafeEqual } from 'node:crypto';
import { callStalwartJmap } from '@/lib/mail-server-client';
import { pushConfigured, reconcilePushAccounts } from '@/lib/mail-push';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.MAIL_PUSH_CRON_SECRET;
  const supplied = req.headers.get('authorization') || '';
  const digest = (s: string) => createHash('sha256').update(s).digest();
  if (!secret || !timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`))) {
    return new Response(null, { status: 401 });
  }
  if (!pushConfigured()) return new Response(null, { status: 503 });
  try {
    await reconcilePushAccounts(async account => {
      const secret = process.env.REVLET_MAIL_INTERNAL_SECRET;
      if (!secret) throw Error('Session verification unavailable');
      const url = new URL('/api/mail/v1/session', process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me');
      url.search = new URLSearchParams({ orgId: account.orgId, userId: account.userId, email: account.email }).toString();
      const live = await fetch(url, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store',
        signal: AbortSignal.timeout(5000) });
      const data = await live.json();
      if (!live.ok || !data.active || data.mailbox?.stalwartAccountId !== account.stalwartAccountId) {
        throw Error('Mailbox verification failed');
      }
      const accountId = account.stalwartAccountId;
      const response = await callStalwartJmap([['Mailbox/get', {
        accountId, ids: null, properties: ['id', 'role', 'unreadEmails'],
      }, 'b']]);
      const result = response.methodResponses?.find((r: any) => r[0] === 'Mailbox/get' && r[2] === 'b')?.[1];
      const inbox = result?.accountId === accountId && result.list?.find((b: any) => b.role === 'inbox');
      if (!inbox || !Number.isSafeInteger(inbox.unreadEmails) || inbox.unreadEmails < 0) throw Error('Inbox unavailable');
      return inbox.unreadEmails;
    });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
